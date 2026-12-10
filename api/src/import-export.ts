import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
import { AccessGuard, CurrentPrincipal, PermissionGuard, Principal, RequirePermissions } from './auth';
import { analyzePlate, ensureCategories } from './classification';
import { syncListingsAfterInventoryChange } from './listings';

type Upload = { originalname: string; buffer: Buffer; size: number };
type Row = { row: number; number: string; provinceCode: string; province: string; vehicleType: 'CAR' | 'MOTORBIKE'; price: string; originalPrice?: string; description?: string; errors: string[] };

function normalizeExcelPrice(value: string) {
  return /^\d{1,3}([., ])\d{3}(?:\1\d{3})*$/.test(value) ? value.replace(/[., ]/g, '') : value;
}

const headerAliases: Record<string, string> = {
  bienso: 'number',
  sobien: 'number',
  biensso: 'number',
  number: 'number',
  bien: 'number',
  matinh: 'provinceCode',
  matinhthanh: 'provinceCode',
  provincecode: 'provinceCode',
  tinh: 'province',
  tinhthanh: 'province',
  province: 'province',
  loaixe: 'vehicleType',
  loaiphuongtien: 'vehicleType',
  vehicletype: 'vehicleType',
  gia: 'price',
  giaban: 'price',
  price: 'price',
  giagoc: 'originalPrice',
  originalprice: 'originalPrice',
  thongtinchitiet: 'description',
  mota: 'description',
  description: 'description',
};

export function safeExcelCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

const headerKey = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const SPREADSHEETML_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const STRICT_SPREADSHEETML_NS = 'http://purl.oclc.org/ooxml/spreadsheetml/main';

async function normalizeXlsxNamespaces(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const xmlFiles = zip.file(/^xl\/.*\.xml$/i);
  for (const entry of xmlFiles) {
    let xml = await entry.async('string');
    if (xml.includes(STRICT_SPREADSHEETML_NS)) {
      xml = xml.replaceAll(STRICT_SPREADSHEETML_NS, SPREADSHEETML_NS);
    }
    const prefixMatch = xml.match(/xmlns:([a-zA-Z0-9_-]+)="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/);
    if (prefixMatch) {
      const prefix = prefixMatch[1];
      const hasDefaultNs = /\sxmlns="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/.test(xml);
      xml = xml.replace(prefixMatch[0], hasDefaultNs ? '' : `xmlns="${SPREADSHEETML_NS}"`);
      xml = xml.replace(new RegExp(`<(\\/?)${prefix}:`, 'g'), '<$1');
    }
    zip.file(entry.name, xml);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

@Injectable()
export class ImportExportService {
  constructor(private db: PrismaService, private cache: RedisService) {}

  private async workbook(file: Upload) {
    if (!file || file.size > 5 * 1024 * 1024) throw new BadRequestException('Tệp không hợp lệ hoặc vượt quá 5 MB');
    const ext = file.originalname.toLowerCase().split('.').pop();
    if (!['xlsx', 'csv'].includes(ext ?? '')) throw new BadRequestException('Chỉ hỗ trợ tệp .xlsx hoặc .csv');
    const wb = new ExcelJS.Workbook();
    if (ext === 'csv') {
      try {
        await wb.csv.read(Readable.from([file.buffer]));
      } catch {
        throw new BadRequestException('Không thể đọc tệp CSV. Vui lòng kiểm tra mã hóa UTF-8 hoặc tải lại file mẫu.');
      }
      return wb;
    }

    const rawBuffer = Buffer.from(file.buffer);
    if (rawBuffer.length >= 4 && rawBuffer[0] === 0xd0 && rawBuffer[1] === 0xcf && rawBuffer[2] === 0x11 && rawBuffer[3] === 0xe0) {
      throw new BadRequestException('Định dạng .xls cũ chưa được hỗ trợ. Vui lòng lưu lại dưới dạng .xlsx hoặc .csv rồi thử lại.');
    }

    try {
      await wb.xlsx.load(rawBuffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
      return wb;
    } catch {
      try {
        const normalized = await normalizeXlsxNamespaces(rawBuffer);
        const retryWb = new ExcelJS.Workbook();
        await retryWb.xlsx.load(normalized as unknown as Parameters<typeof retryWb.xlsx.load>[0]);
        return retryWb;
      } catch {
        throw new BadRequestException('Không thể đọc tệp Excel (.xlsx). Vui lòng kiểm tra tệp không bị hỏng, không đặt mật khẩu hoặc lưu lại theo file mẫu.');
      }
    }
  }

  async rows(file: Upload, duplicateMode: 'strict' | 'skip' | 'update' = 'strict') {
    const wb = await this.workbook(file);
    const ws = wb.worksheets[0];
    if (!ws) throw new BadRequestException('Tệp không có trang tính');
    if (ws.rowCount > 2001) throw new BadRequestException('Mỗi lần chỉ xử lý tối đa 2.000 dòng');

    const headers = new Map<string, number>();
    ws.getRow(1).eachCell((cell, col) => {
      const field = headerAliases[headerKey(cell.text)];
      if (!field) return;
      if (headers.has(field)) throw new BadRequestException(`Cột bị trùng: ${field}`);
      headers.set(field, col);
    });
    const requiredHeaders = { number: 'Biển số', provinceCode: 'Mã tỉnh', province: 'Tỉnh thành', vehicleType: 'Loại xe', price: 'Giá' };
    const missing = Object.entries(requiredHeaders).filter(([field]) => !headers.has(field)).map(([, label]) => label);
    if (missing.length) throw new BadRequestException(`Thiếu cột bắt buộc: ${missing.join(', ')}. Vui lòng đối chiếu với tệp mẫu.`);

    const output: (Row & { isDuplicate?: boolean })[] = [];
    const seen = new Set<string>();
    for (let n = 2; n <= ws.rowCount; n++) {
      const wsRow = ws.getRow(n);
      if (!wsRow.hasValues) continue;
      const cellFor = (key: string) => {
        const column = headers.get(key);
        return column === undefined ? undefined : wsRow.getCell(column);
      };
      const value = (key: string) => cellFor(key)?.text.trim() ?? '';
      const priceValue = (key: string) => {
        const cell = cellFor(key);
        return typeof cell?.value === 'number' ? String(cell.value) : normalizeExcelPrice(value(key));
      };
      const rawType = headerKey(value('vehicleType'));
      const vehicleType =
        rawType === 'car' || rawType === 'oto'
          ? 'CAR'
          : rawType === 'motorbike' || rawType === 'xemay'
            ? 'MOTORBIKE'
            : '';

      const row: Row & { isDuplicate?: boolean } = {
        row: n,
        number: value('number'),
        provinceCode: value('provinceCode').toUpperCase(),
        province: value('province'),
        vehicleType: vehicleType as Row['vehicleType'],
        price: priceValue('price'),
        originalPrice: priceValue('originalPrice') || undefined,
        description: value('description') || undefined,
        errors: [],
      };
      for (const [field, col] of headers) {
        const cell = wsRow.getCell(col);
        if (cell.type === ExcelJS.ValueType.Formula || cell.isMerged) {
          row.errors.push(`Cột ${field} phải chứa giá trị trực tiếp, không dùng công thức hoặc ô gộp`);
        }
      }
      if (row.number.length < 3 || row.number.length > 32) row.errors.push('Biển số cần từ 3–32 ký tự');
      if (!/^[A-Z0-9]{2,8}$/.test(row.provinceCode)) row.errors.push('Mã tỉnh không hợp lệ');
      if (row.province.length < 2 || row.province.length > 80) row.errors.push('Tên tỉnh thành cần từ 2–80 ký tự');
      if (!row.vehicleType) row.errors.push('Loại xe phải là CAR/Ô tô hoặc MOTORBIKE/Xe máy');
      if (row.description && row.description.length > 3000) row.errors.push('Thông tin chi tiết tối đa 3.000 ký tự');
      if (!/^\d{1,15}$/.test(row.price)) row.errors.push('Giá phải là số nguyên không âm, tối đa 15 chữ số');
      if (row.originalPrice !== undefined && !/^\d{1,15}$/.test(row.originalPrice)) {
        row.errors.push('Giá gốc phải là số nguyên không âm, tối đa 15 chữ số');
      }

      const { normalized } = analyzePlate(row.number);
      if (normalized.length < 4 || normalized.length > 32) row.errors.push('Biển số sau chuẩn hóa cần từ 4–32 ký tự');
      const key = `${row.provinceCode}:${normalized}`;
      if (seen.has(key)) row.errors.push('Dòng bị trùng trong tệp');
      seen.add(key);
      output.push(row);
    }

    const keys = output
      .filter((r) => !r.errors.length)
      .map((r) => ({ provinceCode: r.provinceCode, normalizedNumber: analyzePlate(r.number).normalized }));

    if (keys.length) {
      const existing = await this.db.licensePlate.findMany({
        where: { OR: keys },
        select: { provinceCode: true, normalizedNumber: true, deletedAt: true },
      });
      const existingMap = new Map(existing.map((p) => [`${p.provinceCode}:${p.normalizedNumber}`, p.deletedAt]));
      for (const row of output) {
        const key = `${row.provinceCode}:${analyzePlate(row.number).normalized}`;
        if (existingMap.has(key)) {
          row.isDuplicate = true;
          if (duplicateMode === 'strict') {
            row.errors.push(existingMap.get(key)
              ? 'Biển số đã tồn tại trong thùng rác. Vui lòng khôi phục trước khi cập nhật.'
              : 'Biển số đã tồn tại trong kho');
          } else if (duplicateMode === 'update' && existingMap.get(key)) {
            row.errors.push('Biển số nằm trong thùng rác. Vui lòng khôi phục trước khi cập nhật.');
          }
        }
      }
    }
    return output;
  }

  async template(res: Response) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('BienSo');
    ws.addRow(['Biển số', 'Mã tỉnh', 'Tỉnh thành', 'Loại xe', 'Giá', 'Giá gốc', 'Thông tin chi tiết']);
    ws.addRow(['51K-888.88', '51', 'TP. Hồ Chí Minh', 'Ô tô', 2680000000, '', 'Biển số ô tô tại TP. Hồ Chí Minh.\nLiên hệ để được tư vấn hồ sơ.']);
    ws.addRow(['59-T1 123.45', '59', 'TP. Hồ Chí Minh', 'Xe máy', 15000000, '', 'Biển số xe máy tại TP. Hồ Chí Minh.\nLiên hệ để được tư vấn hồ sơ.']);
    ws.columns = [18, 12, 22, 16, 16, 16, 52].map((width) => ({ width }));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF991B1B' } };
    ws.getColumn(7).alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(2).height = 36;
    ws.getRow(3).height = 36;

    const guide = wb.addWorksheet('Hướng dẫn');
    guide.getColumn(1).width = 26;
    guide.getColumn(2).width = 96;
    guide.addRows([
      ['Mục', 'Cách điền'],
      ['Dòng mẫu', 'Thay hoặc xóa hai dòng ví dụ trong trang BienSo trước khi tải lên.'],
      ['Loại xe', 'Điền Ô tô (hoặc CAR) hay Xe máy (hoặc MOTORBIKE).'],
      ['Thông tin chi tiết', 'Không bắt buộc, tối đa 3.000 ký tự. Có thể xuống dòng trong cùng một ô.'],
      ['Cập nhật biển trùng', 'Điền nội dung mới để thay mô tả. Để trống để giữ nội dung hiện tại.'],
    ]);
    guide.getRow(1).font = { bold: true };
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mau-import-bien-so.xlsx"');
    res.send(Buffer.from(buffer));
  }

  async preview(file: Upload, mode: 'strict' | 'skip' | 'update' = 'strict') {
    const rows = await this.rows(file, mode);
    return {
      fileName: file.originalname,
      totalRows: rows.length,
      validRows: rows.filter((r) => !r.errors.length).length,
      errorRows: rows.filter((r) => r.errors.length).length,
      rows: rows.map((r) => ({ ...r, analysis: analyzePlate(r.number) })),
    };
  }

  async commit(file: Upload, principal: Principal, mode: 'strict' | 'skip' | 'update' = 'strict') {
    const rows = await this.rows(file, mode);
    const errors = rows.flatMap((r) => (r.errors.length ? [{ row: r.row, errors: r.errors }] : []));
    if (errors.length) throw new BadRequestException({ message: 'Tệp có dữ liệu lỗi; chưa có dòng nào được nhập', errors });
    if (!rows.length) throw new BadRequestException('Tệp không có dòng dữ liệu để nhập');

    const job = await this.db.importJob.create({
      data: { fileName: file.originalname, status: 'PROCESSING', totalRows: rows.length, createdById: principal.id },
    });

    let summary: { addedRows: number; updatedRows: number; skippedRows: number };
    try {
      summary = await this.db.$transaction(
        async (tx) => {
          let addedRows = 0;
          let updatedRows = 0;
          let skippedRows = 0;
          for (const row of rows) {
            const analysis = analyzePlate(row.number);
            const slug = `${row.provinceCode}-${analysis.normalized}`.toLowerCase();
            if (row.isDuplicate) {
              if (mode === 'skip') {
                skippedRows++;
                continue;
              }
              if (mode === 'update') {
                const old = await tx.licensePlate.findUnique({ where: { slug } });
                if (!old || old.deletedAt) throw new ConflictException(`Dòng ${row.row}: biển số trong kho vừa thay đổi`);
                const result = await tx.licensePlate.updateMany({
                  where: { id: old.id, deletedAt: null, updatedAt: old.updatedAt },
                  data: {
                    price: row.price,
                    originalPrice: row.originalPrice,
                    province: row.province,
                    ...(row.description === undefined ? {} : { description: row.description, descriptionHtml: null }),
                  },
                });
                if (result.count !== 1) throw new ConflictException(`Dòng ${row.row}: biển số trong kho vừa thay đổi`);
                if (Number(old.price) !== Number(row.price)) {
                  await tx.platePriceHistory.create({ data: { plateId: old.id, oldPrice: old.price, newPrice: row.price, changedById: principal.id } });
                }
                if (Number(old.price) !== Number(row.price) || old.province !== row.province) {
                  await syncListingsAfterInventoryChange(tx, old.id, 'Cập nhật kho từ Excel', principal.id, { price: row.price, province: row.province });
                }
                updatedRows++;
                continue;
              }
            }
            const autoIds = await ensureCategories(tx, row.number);
            const plate = await tx.licensePlate.create({
              data: {
                slug,
                sku: `KBS-${randomBytes(5).toString('hex').toUpperCase()}`,
                number: row.number.trim().toUpperCase(),
                normalizedNumber: analysis.normalized,
                series: analysis.series,
                digitSum: analysis.digitSum,
                digitKnots: analysis.digitKnots,
                provinceCode: row.provinceCode,
                province: row.province.trim(),
                vehicleType: row.vehicleType,
                price: row.price,
                originalPrice: row.originalPrice,
                description: row.description,
                published: false,
                categories: autoIds.length ? { create: autoIds.map((categoryId) => ({ categoryId })) } : undefined,
              },
            });
            await tx.platePriceHistory.create({ data: { plateId: plate.id, newPrice: row.price, changedById: principal.id } });
            await tx.plateStatusHistory.create({ data: { plateId: plate.id, toStatus: 'AVAILABLE', changedById: principal.id, note: 'Nhập Excel, đang ẩn chờ duyệt' } });
            addedRows++;
          }
          await tx.activityLog.create({ data: { userId: principal.id, action: 'plate.import', entity: 'import_job', entityId: job.id, detail: { totalRows: rows.length, mode } } });
          await tx.importJob.update({ where: { id: job.id }, data: { status: 'COMPLETED', importedRows: addedRows + updatedRows } });
          return { addedRows, updatedRows, skippedRows };
        },
        { timeout: 60000 },
      );

    } catch (error) {
      await this.db.importJob.update({ where: { id: job.id }, data: { status: 'FAILED', errorRows: rows.length } });
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Dữ liệu biển số vừa thay đổi. Vui lòng kiểm tra lại tệp.');
      throw error;
    }
    await this.cache.invalidateCatalog();
    return { jobId: job.id, status: 'COMPLETED', importedRows: summary.addedRows + summary.updatedRows, ...summary };
  }

  async export(res: Response, principal: Principal) {
    const plates = await this.db.licensePlate.findMany({
      where: { deletedAt: null },
      include: { categories: { include: { category: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50000,
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('BienSo');
    ws.addRow(['SKU', 'Bien so', 'Ma tinh', 'Tinh thanh', 'Loai xe', 'Gia', 'Trang thai', 'Cong khai', 'VIP', 'Danh muc', 'Cap nhat']);
    for (const p of plates) {
      ws.addRow([
        safeExcelCell(p.sku),
        safeExcelCell(p.number),
        safeExcelCell(p.provinceCode),
        safeExcelCell(p.province),
        safeExcelCell(p.vehicleType),
        Number(p.price),
        p.status,
        p.published ? 'Co' : 'Khong',
        p.vip ? 'Co' : 'Khong',
        safeExcelCell(p.categories.map((x) => x.category.name).join(', ')),
        p.updatedAt,
      ]);
    }
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    await this.db.exportJob.create({ data: { fileName: 'kho-bien-so.xlsx', status: 'COMPLETED', totalRows: plates.length, createdById: principal.id } });
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="kho-bien-so.xlsx"');
    res.send(Buffer.from(buffer));
  }
}

@Controller('admin/import')
@UseGuards(AccessGuard, PermissionGuard)
export class ImportExportController {
  constructor(private service: ImportExportService) {}

  @Get('template')
  @RequirePermissions('plates.import')
  template(@Res() res: Response) {
    return this.service.template(res);
  }

  @Post('preview')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @RequirePermissions('plates.import')
  preview(@UploadedFile() file: Upload, @Query('mode') mode?: string) {
    return this.service.preview(file, mode === 'skip' || mode === 'update' ? mode : 'strict');
  }

  @Post('commit')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @RequirePermissions('plates.import')
  commit(@UploadedFile() file: Upload, @Query('mode') mode: 'strict' | 'skip' | 'update' = 'strict', @CurrentPrincipal() principal: Principal) {
    return this.service.commit(file, principal, ['strict', 'skip', 'update'].includes(mode) ? mode : 'strict');
  }

  @Get('export')
  @RequirePermissions('plates.export')
  export(@Res() res: Response, @CurrentPrincipal() principal: Principal) {
    return this.service.export(res, principal);
  }
}

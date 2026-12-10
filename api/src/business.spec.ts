import test from 'node:test';
import assert from 'node:assert/strict';
import { FengShuiService, getBirthYearElement } from './feng-shui';
import { ImportExportService } from './import-export';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { BadRequestException } from '@nestjs/common';

test('getBirthYearElement maps Vietnamese birth years accurately', () => {
  assert.equal(getBirthYearElement(1990), 'THO'); // Canh Ngọ - Lộ Bàng Thổ
  assert.equal(getBirthYearElement(1984), 'KIM'); // Giáp Tý - Hải Trung Kim
  assert.equal(getBirthYearElement(1994), 'HOA'); // Giáp Tuất - Sơn Đầu Hỏa
});

test('FengShuiService.analyze returns folklore disclaimer and compatibility summary', async () => {
  const mockDb = {
    fengShuiRule: {
      findMany: async () => [
        { key: 'digit_8', category: 'DIGIT', title: 'Số 8 - Bát', element: 'THO', weight: 10, description: 'Phát triển', active: true },
        { key: 'pair_88', category: 'PAIR', title: 'Cặp 88', element: 'THO', weight: 10, description: 'Song phát', active: true },
      ],
    },
  };
  const service = new FengShuiService(mockDb as never);
  const res = await service.analyze('51K-888.88', 1990);
  assert.equal(res.knots, 6);
  assert.equal(res.dominantElement.code, 'THO');
  assert.equal(res.compatibility?.status, 'TƯƠNG HỢP');
  assert.ok(res.disclaimer.includes('tham khảo'));
});

test('ImportExportService parses Vietnamese header "Bien so" without failing missing column', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BienSo');
  ws.addRow(['Bien so', 'Ma tinh', 'Tinh thanh', 'Loai xe', 'Gia']);
  ws.addRow(['51K-888.88', '51', 'TP. Ho Chi Minh', 'CAR', '2680000000']);
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());

  const mockDb = {
    licensePlate: { findMany: async () => [] },
  };
  const mockCache = { invalidateCatalog: async () => {} };
  const svc = new ImportExportService(mockDb as never, mockCache as never);

  const rows = await svc.rows({ originalname: 'test.xlsx', buffer, size: buffer.length }, 'strict');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].errors.length, 0);
  assert.equal(rows[0].number, '51K-888.88');
  assert.equal(rows[0].vehicleType, 'CAR');
});

test('Excel template previews both vehicle types and commits multiline plate descriptions', async () => {
  const created: { vehicleType: string; description?: string }[] = [];
  const updated: { description?: string }[] = [];
  const tx = {
    licensePlate: {
      findUnique: async () => ({ id: 'existing', price: '2680000000', province: 'TP. Hồ Chí Minh', updatedAt: new Date() }),
      updateMany: async ({ data }: { data: { description?: string } }) => { updated.push(data); return { count: 1 }; },
      create: async ({ data }: { data: { vehicleType: string; description?: string } }) => { created.push(data); return { id: 'new' }; },
    },
    plateClassificationRule: { findMany: async () => [] },
    plateCategory: { upsert: async () => ({ id: 'category' }) },
    platePriceHistory: { create: async () => {} },
    plateStatusHistory: { create: async () => {} },
    activityLog: { create: async () => {} },
    importJob: { update: async () => {} },
  };
  const db = {
    licensePlate: { findMany: async () => [{ provinceCode: '51', normalizedNumber: '51K88888', deletedAt: null }] },
    importJob: { create: async () => ({ id: 'import' }) },
    $transaction: async (run: (client: typeof tx) => unknown) => run(tx),
  };
  const service = new ImportExportService(db as never, { invalidateCatalog: async () => {} } as never);
  let buffer: Buffer = Buffer.alloc(0);
  await service.template({ setHeader() {}, send: (value: Buffer) => { buffer = value; } } as never);
  const file = { originalname: 'template.xlsx', buffer, size: buffer.length };
  const preview = await service.preview(file, 'update');
  assert.equal(preview.errorRows, 0);
  assert.deepEqual(preview.rows.map((row) => row.vehicleType), ['CAR', 'MOTORBIKE']);
  assert.ok(preview.rows.every((row) => row.description?.includes('\n')));

  const result = await service.commit(file, { id: 'admin' } as never, 'update');
  assert.equal(result.addedRows, 1);
  assert.equal(result.updatedRows, 1);
  assert.equal(updated[0].description, preview.rows[0].description);
  assert.equal(created[0].vehicleType, 'MOTORBIKE');
  assert.equal(created[0].description, preview.rows[1].description);
});

test('Excel import preserves worksheet row numbers and rejects invalid prices', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BienSo');
  ws.addRow(['Bien so', 'Ma tinh', 'Tinh thanh', 'Loai xe', 'Gia', 'Gia goc']);
  ws.getRow(3).values = ['51K-888.88', '51', 'TP. Ho Chi Minh', 'CAR', '-1200'];
  ws.addRow(['51K-888.89', '51', 'TP. Ho Chi Minh', 'CAR', '2.680.000.000', 'abc']);
  ws.addRow(['51K-888.90', '51', 'TP. Ho Chi Minh', 'CAR', 1.123]);
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const svc = new ImportExportService({} as never, {} as never);

  const preview = await svc.preview({ originalname: 'test.xlsx', buffer, size: buffer.length });
  assert.deepEqual(preview.rows.map(row => row.row), [3, 4, 5]);
  assert.equal(preview.rows[0].price, '-1200');
  assert.equal(preview.rows[1].price, '2680000000');
  assert.equal(preview.rows[2].price, '1.123');
  assert.equal(preview.errorRows, 3);
});

test('Excel import accepts common Vietnamese headers and skips formatting-only rows', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BienSo');
  ws.addRow(['Số biển', 'Mã tỉnh thành', 'Tỉnh thành', 'Loại xe', 'Giá bán']);
  ws.addRow(['51K-888.88', '51', 'TP. Hồ Chí Minh', 'Ô tô', '2.680.000.000']);
  ws.getCell('A3').font = { bold: true };
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const service = new ImportExportService({ licensePlate: { findMany: async () => [] } } as never, {} as never);
  const result = await service.preview({ originalname: 'test.xlsx', buffer, size: buffer.length });
  assert.equal(result.totalRows, 1);
  assert.equal(result.errorRows, 0);
  assert.equal(result.rows[0].price, '2680000000');
});

test('Excel import rejects duplicate mapped headers and formula values', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BienSo');
  ws.addRow(['Bien so', 'Ma tinh', 'Tinh thanh', 'Loai xe', 'Gia', 'price']);
  ws.addRow(['51K-888.88', '51', 'TP. Ho Chi Minh', 'CAR', { formula: '1+2', result: 3 }]);
  const service = new ImportExportService({} as never, {} as never);
  const preview = async () => {
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return service.preview({ originalname: 'test.xlsx', buffer, size: buffer.length });
  };
  await assert.rejects(preview, /Cột bị trùng: price/);
  ws.getCell('F1').value = null;
  assert.match((await preview()).rows[0].errors.join(' '), /không dùng công thức/);
});

test('ImportExportService handles prefixed XML (<x:workbook>) .xlsx files without 500 error', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BienSo');
  ws.addRow(['Bien so', 'Ma tinh', 'Tinh thanh', 'Loai xe', 'Gia']);
  ws.addRow(['30L-567.89', '30', 'Ha Noi', 'CAR', '980000000']);
  const baseBuffer = Buffer.from(await wb.xlsx.writeBuffer());

  // Rewrite xl/workbook.xml and xl/worksheets/sheet1.xml using <x:...> namespace prefix (as produced by OpenXML SDK / ClosedXML)
  const zip = await JSZip.loadAsync(baseBuffer);
  for (const name of ['xl/workbook.xml', 'xl/worksheets/sheet1.xml']) {
    const xml = await zip.file(name)?.async('string');
    if (xml) {
      const prefixed = xml
        .replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
        .replace(/<(\/?)([a-zA-Z_][a-zA-Z0-9_-]*)/g, '<$1x:$2');
      zip.file(name, prefixed);
    }
  }
  const prefixedBuffer = await zip.generateAsync({ type: 'nodebuffer' });

  const mockDb = { licensePlate: { findMany: async () => [] } };
  const mockCache = { invalidateCatalog: async () => {} };
  const svc = new ImportExportService(mockDb as never, mockCache as never);

  const rows = await svc.rows({ originalname: 'prefixed.xlsx', buffer: prefixedBuffer, size: prefixedBuffer.length }, 'strict');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].number, '30L-567.89');
  assert.equal(rows[0].errors.length, 0);
});

test('ImportExportService throws BadRequestException instead of 500 on corrupted .xlsx', async () => {
  const mockDb = { licensePlate: { findMany: async () => [] } };
  const mockCache = { invalidateCatalog: async () => {} };
  const svc = new ImportExportService(mockDb as never, mockCache as never);
  const badBuf = Buffer.from('not-a-valid-xlsx-zip');

  await assert.rejects(
    () => svc.rows({ originalname: 'broken.xlsx', buffer: badBuf, size: badBuf.length }, 'strict'),
    (err: unknown) => err instanceof BadRequestException,
  );
});

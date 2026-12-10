import { Body, Controller, Delete, Get, Injectable, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { getAdminRevision } from './admin-revision';
import { type Prisma, UserStatus } from '@prisma/client';
import { RedisService } from './redis';
import { PrismaService } from './prisma';
import { AccessGuard, CurrentPrincipal, Principal, PermissionGuard, RequirePermissions, SuperAdminGuard } from './auth';
import { analyzePlate, ensureCategories } from './classification';
import { BANNER_POSITIONS, BANNER_SIZE_PRESETS, BannerPosition, BannerSizePreset, optimizeAndSaveBannerImage, removeLocalBannerFileIfUnused, SHELF_PLACEMENTS, ShelfPlacement } from './banner-upload';
import { syncListingsAfterInventoryChange } from './listings';
import { PostsService, sanitizePostHtml, stripHtmlToText } from './posts';

class CreatePlateDto {
  @IsString() @Length(3,32) number!: string;
  @IsString() @Length(2,8) provinceCode!: string;
  @IsString() @Length(2,80) province!: string;
  @IsIn(['CAR','MOTORBIKE']) vehicleType!: string;
  @IsString() @Matches(/^\d{1,15}$/) price!: string;
  @IsOptional() @IsString() @Matches(/^\d{1,15}$/) originalPrice?: string | null;
  @IsOptional() @IsString() @Length(0,3000) description?: string;
  @ValidateIf((_, value) => value !== undefined) @IsString() @Length(0,30000) descriptionHtml?: string;
  @IsOptional() @IsBoolean() published?: boolean;
  @IsOptional() @IsBoolean() vip?: boolean;
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @IsArray() @IsString({ each:true }) categoryIds?: string[];
  @IsOptional() @IsBoolean() autoClassify?: boolean;
}

function plateDescriptionData(input: CreatePlateDto): Pick<Prisma.LicensePlateUncheckedCreateInput, 'description' | 'descriptionHtml'> {
  if (input.descriptionHtml === undefined) {
    return input.description === undefined ? {} : { description: input.description, descriptionHtml: null };
  }
  const html = sanitizePostHtml(input.descriptionHtml);
  const text = stripHtmlToText(html);
  const hasContent = Boolean(text) || /<(img|video|iframe|table|hr)\b/i.test(html);
  return {
    description: Array.from(text).slice(0, 3000).join(''),
    descriptionHtml: hasContent ? html : null,
  };
}
const plateStatuses = ['AVAILABLE','RESERVED','CONSULTING','TRANSACTING','SOLD','HIDDEN'] as const;
class UpdatePlateDto extends CreatePlateDto {
  @IsOptional() @IsIn(plateStatuses) status?: string;
  @ValidateIf((_, value) => value !== undefined) @IsISO8601({ strict: true }) expectedUpdatedAt?: string;
}
class PlateBatchChanges {
  @ValidateIf((_, value) => value !== undefined) @IsIn(plateStatuses) status?: typeof plateStatuses[number];
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() published?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() vip?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsString() @Matches(/^\d{1,15}$/) price?: string;
}
export class BulkPlateDto extends PlateBatchChanges {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ArrayUnique()
  @IsString({each:true}) @Length(1,191,{each:true}) ids!: string[];
}
class PlateBatchRow extends PlateBatchChanges {
  @IsString() @Length(1,191) id!: string;
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() featured?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsString() @Matches(/\S/) @Length(2,80) province?: string;
}
export class EditPlateBatchDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @ArrayUnique((row: PlateBatchRow | null) => row?.id)
  @IsObject({each:true}) @ValidateNested({each:true}) @Type(()=>PlateBatchRow) rows!: PlateBatchRow[];
}
class AdminQuery {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsIn(['AVAILABLE','RESERVED','CONSULTING','TRANSACTING','SOLD','HIDDEN']) status?: string;
  @IsOptional() @IsIn(['active','deleted','all']) deleted?: string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit = 25;
}
class ConsultationQuery {
  @IsOptional() @IsIn(['NEW','CONTACTED','QUALIFIED','CLOSED','SPAM']) status?: string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit = 25;
}
class ConsultationUpdate { @IsIn(['NEW','CONTACTED','QUALIFIED','CLOSED','SPAM']) status!: string; @IsOptional() @IsString() assignedToId?: string; }
class CategoryDto { @IsString() @Length(2,100) name!:string; @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug?:string; }
class BannerDto {
  @IsOptional() @IsString() @Length(0,180) title?:string;
  @IsOptional() @IsString() @Length(0,300) subtitle?:string;
  @IsOptional() @IsString() @Length(0,80) ctaLabel?:string;
  @IsOptional() @IsIn([...BANNER_POSITIONS]) position?: BannerPosition;
  @IsOptional() @IsString() @Length(0,80) homeShelfId?:string;
  @IsOptional() @IsIn([...SHELF_PLACEMENTS]) shelfPlacement?: ShelfPlacement;
  @IsOptional() @IsIn([...BANNER_SIZE_PRESETS]) sizePreset?: BannerSizePreset;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(80) @Max(1920) width?:number;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(48) @Max(1200) height?:number;
  @IsString() @Matches(/^(\/|https:\/\/)/) imageUrl!:string;
  @IsOptional() @IsString() @Matches(/^$|^(\/|https:\/\/)/) mobileImageUrl?:string;
  @IsOptional() @IsString() @Matches(/^$|^(\/|https:\/\/)/) linkUrl?:string;
  @IsOptional() @IsBoolean() active?:boolean;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(0) sortOrder=0;
  @IsOptional() @IsISO8601() startsAt?:string;
  @IsOptional() @IsISO8601() endsAt?:string;
}
class BannerReorderItemDto { @IsString() id!:string; @Type(()=>Number) @IsInt() @Min(0) sortOrder!:number; }
class ReorderBannersDto { @IsArray() @ValidateNested({each:true}) @Type(()=>BannerReorderItemDto) items!:BannerReorderItemDto[]; }
class CreateTransactionDto { @IsString() plateId!:string; @IsString() customerId!:string; @IsString() @Matches(/^\d{1,15}$/) salePrice!:string; @IsBoolean() legalVerified!:boolean; @IsString() @Length(10,3000) verificationNote!:string; @IsOptional() @IsString() consultationId?:string; }
class TransactionStatusDto { @IsIn(['DOCUMENT_REVIEW','DEPOSITED','IN_PROGRESS','COMPLETED','CANCELLED','REFUNDED']) status!:string; @IsOptional() @IsString() @Length(0,1000) note?:string; }
class RoleDto { @IsString() @Length(1,64) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug!:string; @IsString() @Length(2,100) name!:string; @IsArray() @IsString({each:true}) permissions!:string[]; }
class UserAdminDto { @IsIn(['ACTIVE','DISABLED']) status!:string; @IsArray() @IsString({each:true}) roleSlugs!:string[]; }
class CreateStaffUserDto {
  @IsEmail() @Length(1, 190) email!: string;
  @IsString() @Length(2, 120) fullName!: string;
  @IsString() @Length(12, 256) password!: string;
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) roleSlug!: string;
}
class CustomerDto { @IsString() @Length(2,120) name!:string; @IsString() @Matches(/^[0-9+().\s-]{9,24}$/) phone!:string; @IsOptional() @IsEmail() email?:string; @IsOptional() @IsString() @Length(0,5000) notes?:string; }
class CustomerQuery { @IsOptional() @IsString() q?:string; @IsOptional() @Type(()=>Number) @IsInt() @Min(1) page=1; @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=25; }

@Injectable()
export class AdminService {
  constructor(private db: PrismaService, private cache: RedisService) {}
  dashboard() { return this.db.$transaction(async (tx) => {
    const [plates,totalAvailable,totalSold,totalReserved,totalConsulting,totalHidden,totalCustomers,newConsultations,openConsultations,cartRequests,activeCartItems,recent,byProvince,byVehicle,topViewed,txTotals,depositTotals,viewsAgg] = await Promise.all([
      tx.licensePlate.count({ where: { deletedAt: null } }),
      tx.licensePlate.count({ where: { status:'AVAILABLE', deletedAt:null } }),
      tx.licensePlate.count({ where: { status:'SOLD', deletedAt:null } }),
      tx.licensePlate.count({ where: { status:'RESERVED', deletedAt:null } }),
      tx.licensePlate.count({ where: { status:'CONSULTING', deletedAt:null } }),
      tx.licensePlate.count({ where: { status:'HIDDEN', deletedAt:null } }),
      tx.customer.count(),
      tx.consultationRequest.count({ where: { status:'NEW' } }),
      tx.consultationRequest.count({ where: { status:{ in:['NEW','CONTACTED','QUALIFIED'] } } }),
      tx.consultationRequest.count({ where: { source:{ in:['CART_CONSULTATION','CART_HOLD_REQUEST'] } } }),
      tx.cartItem.count(),
      tx.consultationRequest.findMany({ orderBy:{createdAt:'desc'}, take:6, select:{id:true,name:true,phone:true,plateNumber:true,source:true,status:true,createdAt:true} }),
      tx.licensePlate.groupBy({ by:['province'], where:{deletedAt:null}, _count:{_all:true}, orderBy:{_count:{province:'desc'}}, take:8 }),
      tx.licensePlate.groupBy({ by:['vehicleType'], where:{deletedAt:null}, _count:{_all:true} }),
      tx.licensePlate.findMany({ where:{deletedAt:null}, orderBy:{views:'desc'}, take:5, select:{id:true,number:true,province:true,views:true,price:true} }),
      tx.transaction.aggregate({ where:{status:'COMPLETED'}, _sum:{salePrice:true} }),
      tx.deposit.aggregate({ where:{status:'VERIFIED'}, _sum:{amount:true} }),
      tx.licensePlate.aggregate({ where:{deletedAt:null}, _sum:{views:true} }),
    ]);
    return {
      plates, totalAvailable, totalSold, totalReserved, totalConsulting, totalHidden, totalCustomers,
      newConsultations, openConsultations, cartRequests, activeCartItems, recent,
      totalViews: viewsAgg._sum.views ?? 0,
      totalTransactionValue: txTotals._sum.salePrice?.toString() ?? '0',
      totalDepositValue: depositTotals._sum.amount?.toString() ?? '0',
      byProvince: byProvince.map(x => ({ name: x.province, count: x._count._all })),
      byVehicle: byVehicle.map(x => ({ name: x.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy', count: x._count._all })),
      topViewed,
    };
  }); }
  async listPlates(query: AdminQuery) {
    const deletedFilter = query.deleted === 'deleted' ? { deletedAt: { not: null } } : query.deleted === 'all' ? {} : { deletedAt: null };
    const q = query.q?.trim();
    const normalized = q && /\d/.test(q) ? analyzePlate(q).normalized : '';
    const where = { ...deletedFilter, ...(query.status ? { status: query.status as never } : {}), ...(q ? { OR:[{ number:{contains:q} },{ sku:{contains:q} },{ province:{contains:q} },...(normalized ? [{ normalizedNumber:{contains:normalized} }] : [])] } : {}) };
    const [items,total] = await this.db.$transaction([this.db.licensePlate.findMany({where,include:{categories:{include:{category:true}}},orderBy:[{updatedAt:'desc'},{id:'desc'}],skip:(query.page-1)*query.limit,take:query.limit}),this.db.licensePlate.count({where})]);
    return {items,total,page:query.page,pages:Math.ceil(total/query.limit)};
  }
  async createPlate(input: CreatePlateDto, principal: Principal) {
    const analysis=analyzePlate(input.number); const normalizedNumber=analysis.normalized;
    if (normalizedNumber.length < 4) throw new ConflictException('Biển số không hợp lệ');
    const slug = `${input.provinceCode}-${normalizedNumber}`.toLowerCase();
    const softDeleted = await this.db.licensePlate.findFirst({ where: { slug, deletedAt: { not: null } }, select: { id: true } });
    if (softDeleted) throw new ConflictException('Biển số này nằm trong thùng rác (đã xóa mềm); vui lòng khôi phục thay vì tạo mới');
    try { const created=await this.db.$transaction(async (tx) => {
      const autoIds=await ensureCategories(tx,input.number); const categoryIds=[...new Set([...(input.categoryIds??[]),...autoIds])];
       const plate = await tx.licensePlate.create({data:{slug,sku:`KBS-${randomBytes(5).toString('hex').toUpperCase()}`,number:input.number.trim().toUpperCase(),normalizedNumber,series:analysis.series,digitSum:analysis.digitSum,digitKnots:analysis.digitKnots,provinceCode:input.provinceCode.toUpperCase(),province:input.province.trim(),vehicleType:input.vehicleType,price:input.price,originalPrice:input.originalPrice,...plateDescriptionData(input),published:input.published??false,vip:input.vip??false,featured:input.featured??false,categories:categoryIds.length?{create:categoryIds.map(categoryId=>({categoryId}))}:undefined},include:{categories:{include:{category:true}}}});
      await Promise.all([
        tx.platePriceHistory.create({data:{plateId:plate.id,newPrice:input.price,changedById:principal.id}}),
        tx.plateStatusHistory.create({data:{plateId:plate.id,toStatus:plate.status,changedById:principal.id,note:'Tạo biển số'}}),
        tx.activityLog.create({data:{userId:principal.id,action:'plate.create',entity:'license_plate',entityId:plate.id,detail:{number:plate.number}}}),
      ]);
      return plate;
    }); await this.cache.invalidateCatalog(); return created; } catch (error) { if ((error as {code?:string}).code==='P2002') throw new ConflictException('Biển số hoặc mã định danh đã tồn tại'); throw error; }
  }
  async updatePlate(id:string,input:UpdatePlateDto,principal:Principal) {
    const old=await this.db.licensePlate.findFirst({where:{id,deletedAt:null}}); if(!old) throw new NotFoundException('Không tìm thấy biển số');
    if(input.expectedUpdatedAt !== undefined && new Date(input.expectedUpdatedAt).getTime() !== old.updatedAt.getTime()) {
      throw new ConflictException('Biển số đã thay đổi từ khi mở biểu mẫu. Vui lòng tải lại trước khi sửa.');
    }
    const nextStatus = input.status ?? old.status;
    if (input.status && input.status !== old.status) {
      const activeTx = await this.db.transaction.count({ where: { plateId: id, status: { in: ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'] } } });
      if (activeTx > 0) throw new ConflictException('Biển số đang thuộc giao dịch hoạt động; vui lòng cập nhật qua quy trình giao dịch');
    }
    const analysis=analyzePlate(input.number);const normalizedNumber=analysis.normalized; const slug=`${input.provinceCode}-${normalizedNumber}`.toLowerCase();
    try { const updated=await this.db.$transaction(async(tx)=>{
      const shouldReplaceCategories = input.categoryIds !== undefined || input.autoClassify === true || old.normalizedNumber !== normalizedNumber;
      let categoriesUpdate: { deleteMany: Record<string, never>; create: { categoryId: string }[] } | undefined;
      if (shouldReplaceCategories) {
        const needsAuto = input.autoClassify === true || old.normalizedNumber !== normalizedNumber || input.categoryIds === undefined;
        const autoIds = needsAuto ? await ensureCategories(tx, input.number) : [];
        const categoryIds = input.categoryIds
          ? [...new Set([...input.categoryIds, ...(input.autoClassify === true || old.normalizedNumber !== normalizedNumber ? autoIds : [])])]
          : autoIds;
        categoriesUpdate = { deleteMany: {}, create: categoryIds.map((categoryId) => ({ categoryId })) };
      }
      const nextPublished = nextStatus==='SOLD'||nextStatus==='HIDDEN'?false:input.published??old.published;
       const updated=await tx.licensePlate.update({where:{id,deletedAt:null,status:old.status,updatedAt:old.updatedAt},data:{slug,number:input.number.trim().toUpperCase(),normalizedNumber,series:analysis.series,digitSum:analysis.digitSum,digitKnots:analysis.digitKnots,provinceCode:input.provinceCode.toUpperCase(),province:input.province.trim(),vehicleType:input.vehicleType,price:input.price,originalPrice:input.originalPrice,...plateDescriptionData(input),published:nextPublished,vip:input.vip??old.vip,featured:input.featured??old.featured,status:nextStatus as never,...(categoriesUpdate?{categories:categoriesUpdate}:{})},include:{categories:{include:{category:true}}}});
      if(Number(old.price)!==Number(input.price)) await tx.platePriceHistory.create({data:{plateId:id,oldPrice:old.price,newPrice:input.price,changedById:principal.id}});
      if(input.status&&old.status!==input.status) await tx.plateStatusHistory.create({data:{plateId:id,fromStatus:old.status,toStatus:input.status as never,changedById:principal.id}});
      if(Number(old.price)!==Number(input.price)||old.status!==nextStatus||old.province!==updated.province){
        await syncListingsAfterInventoryChange(tx, id, `Đồng bộ từ kho biển số (${updated.number}: ${nextStatus}, ${input.price}đ)`, principal.id, { price: input.price, status: nextStatus, province: updated.province });
      }
      await tx.activityLog.create({data:{userId:principal.id,action:'plate.update',entity:'license_plate',entityId:id,detail:{number:updated.number}}}); return updated;
    }); await this.cache.invalidateCatalog(); return updated; } catch(error){
      const code = (error as {code?:string}).code;
      if(code==='P2002') throw new ConflictException('Biển số hoặc mã định danh đã tồn tại');
      if(code==='P2025') throw new ConflictException('Biển số hoặc danh mục vừa thay đổi. Vui lòng tải lại danh sách.');
      throw error;
    }
  }
  async softDeletePlate(id:string,principal:Principal) {
    await this.db.$transaction(async tx => {
      const old=await tx.licensePlate.findFirst({where:{id,deletedAt:null}});
      if(!old)throw new NotFoundException('Không tìm thấy biển số');
      const result=await tx.licensePlate.updateMany({
        where:{id,deletedAt:null,status:old.status,updatedAt:old.updatedAt},
        data:{deletedAt:new Date(),published:false,status:'HIDDEN'},
      });
      if(result.count!==1)throw new ConflictException('Biển số vừa thay đổi. Vui lòng tải lại danh sách.');
      const txCount = await tx.transaction.count({ where: { plateId: id } });
      if (txCount > 0) throw new ConflictException('Không thể xóa biển số đã phát sinh giao dịch');
      if(old.status!=='HIDDEN') await tx.plateStatusHistory.create({data:{plateId:id,fromStatus:old.status,toStatus:'HIDDEN',changedById:principal.id,note:'Chuyển vào thùng rác'}});
      await tx.activityLog.create({data:{userId:principal.id,action:'plate.archive',entity:'license_plate',entityId:id,detail:{number:old.number}}});
      await syncListingsAfterInventoryChange(tx, id, `Biển số ${old.number} đã được ẩn vào thùng rác kho`, principal.id, { deleted: true, status: 'HIDDEN' });
    }, { isolationLevel: 'ReadCommitted' });
    await this.cache.invalidateCatalog();
    return {ok:true};
  }
  async restorePlate(id:string,principal:Principal) {
    await this.db.$transaction(async tx => {
      const old=await tx.licensePlate.findFirst({where:{id,deletedAt:{not:null}}});
      if(!old)throw new NotFoundException('Không tìm thấy biển số đã xóa');
      const result=await tx.licensePlate.updateMany({
        where:{id,deletedAt:old.deletedAt,updatedAt:old.updatedAt},data:{deletedAt:null,status:'AVAILABLE'},
      });
      if(result.count!==1)throw new ConflictException('Biển số vừa thay đổi. Vui lòng tải lại danh sách.');
      if(old.status!=='AVAILABLE') await tx.plateStatusHistory.create({data:{plateId:id,fromStatus:old.status,toStatus:'AVAILABLE',changedById:principal.id,note:'Khôi phục từ thùng rác'}});
      await tx.activityLog.create({data:{userId:principal.id,action:'plate.restore',entity:'license_plate',entityId:id,detail:{number:old.number}}});
      await syncListingsAfterInventoryChange(tx, id, `Khôi phục biển số ${old.number} về kho AVAILABLE`, principal.id, { deleted: false, status: 'AVAILABLE' });
    });
    await this.cache.invalidateCatalog();
    return {ok:true};
  }
  async bulkUpdatePlates({ ids, ...changes }:BulkPlateDto,principal:Principal) {
    return this.batchEditPlates(ids.map(id => ({ id, ...changes })), principal, 'plate.bulk_update');
  }
  async batchEditPlates(rows:PlateBatchRow[],principal:Principal,action='plate.batch_edit') {
    const count=await this.db.$transaction(async tx=>{
      let c=0;
      for(const r of [...rows].sort((a,b) => a.id.localeCompare(b.id))){
        const old=await tx.licensePlate.findFirst({where:{id:r.id,deletedAt:null}});
        if(!old) throw new ConflictException('Có biển số đã bị xóa. Vui lòng tải lại danh sách.');
        const data:Record<string,unknown>={};
        if(r.price!==undefined && Number(old.price)!==Number(r.price)) data.price=r.price;
        if(r.status!==undefined&&r.status!==old.status){
          const activeTx=await tx.transaction.count({where:{plateId:r.id,status:{in:['DRAFT','DOCUMENT_REVIEW','DEPOSITED','IN_PROGRESS']}}});
          if(activeTx>0) throw new ConflictException(`Biển ${old.number} đang thuộc giao dịch hoạt động`);
          data.status=r.status;
        }
        const effectiveStatus=r.status??old.status;
        const published=effectiveStatus==='SOLD'||effectiveStatus==='HIDDEN'?false:r.published??old.published;
        if(published!==old.published) data.published=published;
        if(r.vip!==undefined && r.vip!==old.vip) data.vip=r.vip;
        if(r.featured!==undefined && r.featured!==old.featured) data.featured=r.featured;
        if(r.province!==undefined && r.province.trim()!==old.province) data.province=r.province.trim();
        if(!Object.keys(data).length) continue;
        const result = await tx.licensePlate.updateMany({
          where:{id:r.id,deletedAt:null,status:old.status,updatedAt:old.updatedAt},data,
        });
        if(result.count!==1) throw new ConflictException(`Biển ${old.number} vừa thay đổi. Vui lòng tải lại danh sách.`);
        if(data.price&&Number(old.price)!==Number(data.price)) await tx.platePriceHistory.create({data:{plateId:r.id,oldPrice:old.price,newPrice:String(data.price),changedById:principal.id}});
        if(data.status&&old.status!==data.status) await tx.plateStatusHistory.create({data:{plateId:r.id,fromStatus:old.status,toStatus:data.status as never,changedById:principal.id}});
        if(data.price||data.status||data.province){
          await syncListingsAfterInventoryChange(tx, r.id, `Sửa nhanh Excel biển ${old.number}`, principal.id, { price: data.price, status: data.status, province: data.province });
        }
        c++;
      }
      if(c) await tx.activityLog.create({data:{userId:principal.id,action,entity:'license_plate',detail:{updated:c}}});
      return c;
    });
    if(count) await this.cache.invalidateCatalog();
    return {updated:count};
  }
  async reclassifyAll(preview:boolean,principal:Principal) {
    const plates=await this.db.licensePlate.findMany({where:{deletedAt:null},select:{id:true,number:true}});
    if(preview){
      return {preview:true,total:plates.length,samples:plates.slice(0,25).map(p=>({id:p.id,number:p.number,tags:analyzePlate(p.number).tags}))};
    }
    let updated=0;
    await this.db.$transaction(async tx=>{
      for(const p of plates){
        const catIds=await ensureCategories(tx,p.number);
        await tx.plateCategoryMap.deleteMany({where:{plateId:p.id}});
        if(catIds.length) await tx.plateCategoryMap.createMany({data:catIds.map(categoryId=>({plateId:p.id,categoryId}))});
        updated++;
      }
      await tx.activityLog.create({data:{userId:principal.id,action:'plate.reclassify',entity:'license_plate',detail:{updated}}});
    },{timeout:60000});
    await this.cache.invalidateCatalog();
    return {preview:false,updated};
  }
  categories(){return this.db.plateCategory.findMany({include:{_count:{select:{maps:true}}},orderBy:{name:'asc'}});}
  async createCategory(input:CategoryDto){const slug=input.slug??input.name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const category=await this.db.plateCategory.create({data:{slug,name:input.name.trim()}});await this.cache.invalidateCatalog();return category;}
  async updateCategory(id:string,input:CategoryDto){const slug=input.slug??input.name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');try{const category=await this.db.plateCategory.update({where:{id},data:{slug,name:input.name.trim()}});await this.cache.invalidateCatalog();return category;}catch(error){if((error as {code?:string}).code==='P2025')throw new NotFoundException('Không tìm thấy danh mục');throw error;}}
  async deleteCategory(id:string){const used=await this.db.plateCategoryMap.count({where:{categoryId:id}});if(used)throw new ConflictException('Danh mục đang được sử dụng bởi biển số');try{await this.db.plateCategory.delete({where:{id}});await this.cache.invalidateCatalog();return {ok:true};}catch(error){if((error as {code?:string}).code==='P2025')throw new NotFoundException('Không tìm thấy danh mục');throw error;}}
  banners(){return this.db.banner.findMany({orderBy:[{position:'asc'},{homeShelfId:'asc'},{shelfPlacement:'asc'},{sortOrder:'asc'},{updatedAt:'desc'}]});}
  bannerMedia(){return this.db.media.findMany({orderBy:{createdAt:'desc'},take:40});}
  async uploadBannerMedia(file:{originalname:string;buffer:Buffer;size:number}|undefined,variant:'desktop'|'mobile',position:BannerPosition,principal:Principal){
    const result=await optimizeAndSaveBannerImage(file,variant,position);
    const media=await this.db.media.create({data:{fileName:result.fileName,mimeType:result.mimeType,size:result.optimizedSize,url:result.url,createdBy:principal.id}});
    await this.db.activityLog.create({data:{userId:principal.id,action:'banner.upload',entity:'media',entityId:media.id,detail:{fileName:result.fileName,variant,position,originalSize:result.originalSize,optimizedSize:result.optimizedSize}}});
    return {...result,id:media.id};
  }
  async saveBanner(id:string|undefined,input:BannerDto,principal:Principal){
    if(input.startsAt&&input.endsAt&&new Date(input.startsAt)>=new Date(input.endsAt)){
      throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu hiển thị');
    }
    const position=input.position??'HOME_TOP';
    const isHomeShelf=position==='HOME_SHELF';
    const homeShelfId=isHomeShelf?(input.homeShelfId?.trim()||null):null;
    const shelfPlacement=isHomeShelf?(input.shelfPlacement??null):null;
    if(isHomeShelf&&!homeShelfId){
      throw new BadRequestException('Vui lòng chọn khối trang chủ để hiển thị Banner');
    }
    if(isHomeShelf&&!shelfPlacement){
      throw new BadRequestException('Vui lòng chọn vị trí Banner đối với khối trang chủ');
    }
    const sizePreset=input.sizePreset??(isHomeShelf?'AUTO':null);
    const width=input.width??null;
    const height=input.height??null;
    if(sizePreset==='CUSTOM'&&width==null&&height==null){
      throw new BadRequestException('Vui lòng nhập chiều rộng hoặc chiều cao khi chọn kích thước tùy chỉnh');
    }
    const data={
      title:input.title?.trim() ?? '',
      subtitle:input.subtitle?.trim()||null,
      ctaLabel:input.ctaLabel?.trim()||null,
      position,
      homeShelfId,
      shelfPlacement,
      sizePreset,
      width,
      height,
      imageUrl:input.imageUrl.trim(),
      mobileImageUrl:input.mobileImageUrl?.trim()||null,
      linkUrl:input.linkUrl?.trim()||null,
      active:input.active??false,
      sortOrder:input.sortOrder??0,
      startsAt:input.startsAt?new Date(input.startsAt):null,
      endsAt:input.endsAt?new Date(input.endsAt):null,
    };
    try{
      const saved=id?await this.db.banner.update({where:{id},data}):await this.db.banner.create({data});
      await this.db.activityLog.create({data:{userId:principal.id,action:id?'banner.update':'banner.create',entity:'banner',entityId:saved.id,detail:{title:saved.title,position:saved.position,homeShelfId:saved.homeShelfId,shelfPlacement:saved.shelfPlacement,active:saved.active}}});
      await this.cache.invalidateCatalog();
      return saved;
    }catch(error){if((error as {code?:string}).code==='P2025')throw new NotFoundException('Không tìm thấy banner');throw error;}
  }
  async toggleBanner(id:string,principal:Principal){
    const old=await this.db.banner.findUnique({where:{id}});
    if(!old)throw new NotFoundException('Không tìm thấy banner');
    const updated=await this.db.banner.update({where:{id},data:{active:!old.active}});
    await this.db.activityLog.create({data:{userId:principal.id,action:'banner.toggle',entity:'banner',entityId:id,detail:{active:updated.active}}});
    await this.cache.invalidateCatalog();
    return updated;
  }
  async reorderBanners(items:BannerReorderItemDto[],principal:Principal){
    if(!items?.length)return this.banners();
    await this.db.$transaction(async tx=>{
      for(const it of items){
        await tx.banner.updateMany({where:{id:it.id},data:{sortOrder:it.sortOrder}});
      }
      await tx.activityLog.create({data:{userId:principal.id,action:'banner.reorder',entity:'banner',detail:{count:items.length}}});
    });
    await this.cache.invalidateCatalog();
    return this.banners();
  }
  async deleteBanner(id:string,principal:Principal){
    const old=await this.db.banner.findUnique({where:{id}});
    if(!old)throw new NotFoundException('Không tìm thấy banner');
    await this.db.banner.delete({where:{id}});
    const [desktopUsed,mobileUsed]=await Promise.all([
      this.db.banner.count({where:{OR:[{imageUrl:old.imageUrl},{mobileImageUrl:old.imageUrl}]}}),
      old.mobileImageUrl?this.db.banner.count({where:{OR:[{imageUrl:old.mobileImageUrl},{mobileImageUrl:old.mobileImageUrl}]}}):Promise.resolve(0),
    ]);
    await Promise.all([
      removeLocalBannerFileIfUnused(old.imageUrl,desktopUsed>0),
      removeLocalBannerFileIfUnused(old.mobileImageUrl,mobileUsed>0),
    ]);
    await this.db.activityLog.create({data:{userId:principal.id,action:'banner.delete',entity:'banner',entityId:id,detail:{title:old.title}}});
    await this.cache.invalidateCatalog();
    return {ok:true};
  }
  async listConsultations(query:ConsultationQuery) {
    const where=query.status?{status:query.status as never}:{};
    const [items,total]=await this.db.$transaction([
      this.db.consultationRequest.findMany({
        where,
        include:{
          plate:{select:{id:true,slug:true,number:true,price:true,status:true,published:true,deletedAt:true}},
          customer:{select:{id:true,name:true,phone:true,email:true}},
          transactions:{select:{id:true,reference:true,status:true}},
        },
        orderBy:[{createdAt:'desc'},{id:'desc'}],
        skip:(query.page-1)*query.limit,
        take:query.limit,
      }),
      this.db.consultationRequest.count({where}),
    ]);
    return {items,total,page:query.page,pages:Math.ceil(total/query.limit)};
  }
  async updateConsultation(id:string,input:ConsultationUpdate,principal:Principal) {
    const old=await this.db.consultationRequest.findUnique({where:{id}});
    if(!old) throw new NotFoundException('Không tìm thấy yêu cầu tư vấn');
    return this.db.$transaction(async tx=>{
      const updated = await tx.consultationRequest.update({
        where: { id, transactions: { none: { status: 'COMPLETED' } } },
        data: { status: input.status as never, assignedToId: input.assignedToId || undefined },
      }).catch((error: unknown) => {
        if ((error as { code?: string }).code === 'P2025') {
          throw new ConflictException('Không thể chỉnh trạng thái tư vấn khi giao dịch đã hoàn tất.');
        }
        throw error;
      });
      if(old.status!==input.status) await tx.consultationHistory.create({data:{consultationId:id,fromStatus:old.status,toStatus:input.status as never,changedById:principal.id}});
      await tx.activityLog.create({data:{userId:principal.id,action:'consultation.update',entity:'consultation',entityId:id,detail:{from:old.status,to:input.status}}});
      return updated;
    });
  }
  transactions(){return this.db.transaction.findMany({include:{plate:{select:{number:true,slug:true}},customer:{select:{name:true,phone:true}},payments:true,deposits:true,refunds:true,histories:{where:{toStatus:'CANCELLED'},orderBy:{createdAt:'desc'},take:1,select:{note:true,fromStatus:true}}},orderBy:{createdAt:'desc'},take:100});}
  async createTransaction(input:CreateTransactionDto,principal:Principal){
    if(!input.legalVerified)throw new BadRequestException('Chỉ tạo giao dịch sau khi hồ sơ và điều kiện pháp lý được xác minh');
    const created = await this.db.$transaction(async(tx)=>{
      const plate=await tx.licensePlate.findFirst({where:{id:input.plateId,status:'AVAILABLE',deletedAt:null}});
      if(!plate)throw new ConflictException('Biển số không còn khả dụng');
      const activeTxCount=await tx.transaction.count({where:{plateId:plate.id,status:{in:['DRAFT','DOCUMENT_REVIEW','DEPOSITED','IN_PROGRESS']}}});
      if(activeTxCount>0)throw new ConflictException('Biển số đang có giao dịch hoạt động của khách hàng khác');
      const customer=await tx.customer.findUnique({where:{id:input.customerId}});
      if(!customer)throw new NotFoundException('Không tìm thấy khách hàng');
      const reserved=await tx.licensePlate.updateMany({where:{id:plate.id,status:'AVAILABLE',deletedAt:null},data:{status:'RESERVED',published:false}});
      if(reserved.count!==1)throw new ConflictException('Biển số vừa được giữ bởi giao dịch khác');
      const transaction=await tx.transaction.create({data:{reference:`KBS-${randomBytes(6).toString('hex').toUpperCase()}`,plateId:plate.id,customerId:customer.id,consultationId:input.consultationId||undefined,status:'DRAFT',salePrice:input.salePrice,remainingAmount:input.salePrice,legalVerified:true,verificationNote:input.verificationNote.trim(),wasPublished:plate.published}});
      await tx.transactionHistory.create({data:{transactionId:transaction.id,toStatus:'DRAFT',note:`Hồ sơ xác minh: ${input.verificationNote.trim()}`,changedById:principal.id}});
      await tx.plateStatusHistory.create({data:{plateId:plate.id,fromStatus:'AVAILABLE',toStatus:'RESERVED',note:`Giữ chỗ cho giao dịch ${transaction.reference}`,changedById:principal.id}});
      await syncListingsAfterInventoryChange(tx, plate.id, `Giao dịch giữ chỗ ${transaction.reference}: đồng bộ trạng thái RESERVED`, principal.id, { status: 'RESERVED', reference: transaction.reference });
      if(input.consultationId){
        const reqRow=await tx.consultationRequest.findUnique({where:{id:input.consultationId}});
        if(reqRow){
          if(reqRow.status==='NEW'||reqRow.status==='CONTACTED'){
            await tx.consultationRequest.update({where:{id:reqRow.id},data:{status:'QUALIFIED'}});
          }
          await tx.consultationHistory.create({data:{consultationId:reqRow.id,fromStatus:reqRow.status,toStatus:(reqRow.status==='NEW'||reqRow.status==='CONTACTED')?'QUALIFIED':reqRow.status,note:`Đã xác minh pháp lý & tạo giao dịch giữ chỗ ${transaction.reference}`,changedById:principal.id}});
        }
      }
      await tx.activityLog.create({data:{userId:principal.id,action:'transaction.create',entity:'transaction',entityId:transaction.id,detail:{reference:transaction.reference,legalVerified:true,consultationId:input.consultationId}}});
      return transaction;
    });
    await this.cache.invalidateCatalog();
    return created;
  }
  async updateTransaction(id:string,input:TransactionStatusDto | {status:'RESTORE'; note?: never},principal:Principal){
    const transitions:Record<string,string[]>={DRAFT:['DOCUMENT_REVIEW','IN_PROGRESS','CANCELLED'],DOCUMENT_REVIEW:['IN_PROGRESS','CANCELLED'],DEPOSITED:['IN_PROGRESS','CANCELLED'],IN_PROGRESS:['COMPLETED','CANCELLED'],COMPLETED:[],CANCELLED:[],REFUNDED:[]};
    const note = input.note?.trim();
    if(input.status==='CANCELLED'&&!note)throw new BadRequestException('Vui lòng nhập lý do hủy giao dịch');
    const updated = await this.db.$transaction(async(tx)=>{
      const old=await tx.transaction.findUnique({where:{id},include:{plate:true}});
      if(!old)throw new NotFoundException('Không tìm thấy giao dịch');
      if (input.status === 'RESTORE') {
        if (old.status !== 'CANCELLED') throw new ConflictException('Chỉ có thể hoàn tác giao dịch đã hủy.');
        const cancellation = await tx.transactionHistory.findFirst({
          where: { transactionId: id, toStatus: 'CANCELLED' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        const previous = cancellation?.fromStatus;
        if (previous !== 'DRAFT' && previous !== 'DOCUMENT_REVIEW' && previous !== 'DEPOSITED' && previous !== 'IN_PROGRESS') {
          throw new ConflictException('Không tìm thấy bước trước khi hủy để khôi phục giao dịch.');
        }
        const active = await tx.transaction.count({
          where: { plateId: old.plateId, status: { in: ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'] } },
        });
        if (active > 0) throw new ConflictException('Biển số đang có giao dịch khác.');
        const restored = await tx.transaction.updateMany({
          where: { id, status: 'CANCELLED', updatedAt: old.updatedAt },
          data: { status: previous, wasPublished: old.plate.published },
        });
        if (restored.count !== 1) throw new ConflictException('Giao dịch vừa thay đổi. Vui lòng tải lại danh sách.');
        const nextPlateStatus = previous === 'IN_PROGRESS' ? 'TRANSACTING' : 'RESERVED';
        const reserved = await tx.licensePlate.updateMany({
          where: { id: old.plateId, status: 'AVAILABLE', deletedAt: null, published: old.plate.published },
          data: { status: nextPlateStatus, published: false },
        });
        if (reserved.count !== 1) throw new ConflictException('Biển số không còn khả dụng để khôi phục giao dịch.');
        const note = `Hoàn tác hủy giao dịch ${old.reference}`;
        await tx.transactionHistory.create({ data: { transactionId: id, fromStatus: 'CANCELLED', toStatus: previous, note, changedById: principal.id } });
        await tx.plateStatusHistory.create({ data: { plateId: old.plateId, fromStatus: 'AVAILABLE', toStatus: nextPlateStatus, note, changedById: principal.id } });
        await syncListingsAfterInventoryChange(tx, old.plateId, note, principal.id, { status: nextPlateStatus, txStatus: previous });
        await tx.activityLog.create({ data: { userId: principal.id, action: 'transaction.restore', entity: 'transaction', entityId: id, detail: { from: old.status, to: previous } } });
        return tx.transaction.findUniqueOrThrow({ where: { id } });
      }
      if(!transitions[old.status].includes(input.status))throw new ConflictException(`Không thể chuyển giao dịch từ ${old.status} sang ${input.status}`);
      if(input.status==='COMPLETED'&&!old.legalVerified)throw new BadRequestException('Chưa xác minh điều kiện pháp lý');
      if(input.status==='COMPLETED'&&BigInt(old.paidAmount.toString())<BigInt(old.salePrice.toString()))throw new BadRequestException('Giao dịch chưa thu đủ giá bán');
      const updated=await tx.transaction.update({
        where:{id,status:old.status,paidAmount:old.paidAmount,salePrice:old.salePrice},
        data:{status:input.status as never,...(input.status==='COMPLETED'?{completedAt:new Date()}:{})},
      }).catch(error => {
        if((error as {code?:string}).code==='P2025') throw new ConflictException('Giao dịch vừa thay đổi. Vui lòng tải lại danh sách.');
        throw error;
      });
      await tx.transactionHistory.create({data:{transactionId:id,fromStatus:old.status,toStatus:input.status as never,note,changedById:principal.id}});
      const nextPlateStatus = input.status==='COMPLETED'?'SOLD':input.status==='CANCELLED'?'AVAILABLE':input.status==='IN_PROGRESS'?'TRANSACTING':undefined;
      if(nextPlateStatus&&nextPlateStatus!==old.plate.status){
        await tx.licensePlate.update({where:{id:old.plateId},data:{status:nextPlateStatus as never,published:input.status==='CANCELLED'?old.wasPublished:false}});
        await tx.plateStatusHistory.create({data:{plateId:old.plateId,fromStatus:old.plate.status,toStatus:nextPlateStatus as never,note:`Giao dịch ${old.reference}: ${input.status}`,changedById:principal.id}});
        await syncListingsAfterInventoryChange(tx, old.plateId, `Giao dịch ${old.reference} (${input.status}): đồng bộ sang ${nextPlateStatus}`, principal.id, { status: nextPlateStatus, txStatus: input.status });
      }
      await tx.activityLog.create({data:{userId:principal.id,action:'transaction.status',entity:'transaction',entityId:id,detail:{from:old.status,to:input.status}}});
      return updated;
    });
    await this.cache.invalidateCatalog();
    return updated;
  }
  roles(){return this.db.role.findMany({include:{rolePermissions:{include:{permission:true}},_count:{select:{userRoles:true}}},orderBy:{name:'asc'}});}
  permissions() {
    return this.db.permission.findMany({ select: { key: true }, orderBy: { key: 'asc' } });
  }
  async saveRole(input: RoleDto, createOnly = false) {
    const name = input.name.trim();
    if (name.length < 2) throw new BadRequestException('Tên vai trò phải có ít nhất 2 ký tự.');
    if (input.slug === 'super-admin') throw new ConflictException('Vai trò Super Admin chỉ được quản lý qua bootstrap an toàn');
    if (createOnly && input.slug === 'customer') throw new ConflictException('Mã vai trò này được dành cho khách hàng.');
    const perms = await this.db.permission.findMany({ where: { key: { in: input.permissions } }, select: { id: true } });
    if (perms.length !== input.permissions.length) throw new BadRequestException('Danh sách quyền có khóa không hợp lệ hoặc trùng lặp');
    try {
      return await this.db.$transaction(async tx => {
        const existing = createOnly ? null : await tx.role.findUnique({ where: { slug: input.slug } });
        const role = existing
          ? await tx.role.update({ where: { id: existing.id }, data: { name } })
          : await tx.role.create({ data: { slug: input.slug, name } });
        if (existing) await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        if (perms.length) {
          await tx.rolePermission.createMany({ data: perms.map(permission => ({ roleId: role.id, permissionId: permission.id })) });
        }
        return role;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Mã vai trò đã được sử dụng.');
      throw error;
    }
  }
  async deleteRole(slug:string){if(slug==='super-admin'||slug==='customer')throw new ConflictException('Không thể xóa vai trò hệ thống');const role=await this.db.role.findUnique({where:{slug}});if(!role)throw new NotFoundException('Không tìm thấy vai trò');if(await this.db.userRole.count({where:{roleId:role.id}}))throw new ConflictException('Vai trò đang được gán cho tài khoản');await this.db.role.delete({where:{id:role.id}});return {ok:true};}
  users(){return this.db.user.findMany({select:{id:true,email:true,phone:true,fullName:true,status:true,createdAt:true,roles:{select:{role:{select:{id:true,slug:true,name:true}}}}},orderBy:{createdAt:'desc'},take:200});}
  async createStaffUser(input: CreateStaffUserDto, principal: Principal) {
    const fullName = input.fullName.trim();
    if (fullName.length < 2) throw new BadRequestException('Họ và tên phải có ít nhất 2 ký tự.');
    const role = await this.db.role.findUnique({ where: { slug: input.roleSlug }, select: { id: true, slug: true } });
    if (!role || role.slug === 'customer') throw new BadRequestException('Vui lòng chọn vai trò nội bộ hợp lệ.');
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    try {
      return await this.db.$transaction(async tx => {
        const user = await tx.user.create({
          data: {
            email: input.email.trim().toLowerCase(),
            fullName,
            passwordHash,
            roles: { create: { roleId: role.id } },
          },
          select: { id: true, email: true, fullName: true, status: true },
        });
        await tx.activityLog.create({
          data: { userId: principal.id, action: 'user.create', entity: 'user', entityId: user.id, detail: { roleSlug: role.slug } },
        });
        return user;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Email đã được sử dụng.');
      if ((error as { code?: string }).code === 'P2003') throw new ConflictException('Vai trò vừa thay đổi. Vui lòng tải lại danh sách vai trò.');
      throw error;
    }
  }
  async updateUser(id:string,input:UserAdminDto,principal:Principal){if(id===principal.id&&input.status==='DISABLED')throw new ConflictException('Không thể tự vô hiệu hóa phiên Super Admin hiện tại');if(input.roleSlugs.includes('super-admin')&&!principal.roles.includes('super-admin'))throw new ConflictException('Chỉ Super Admin có thể cấp vai trò Super Admin');const roles=await this.db.role.findMany({where:{slug:{in:input.roleSlugs}}});if(roles.length!==new Set(input.roleSlugs).size)throw new BadRequestException('Danh sách vai trò không hợp lệ hoặc trùng lặp');return this.db.$transaction(async tx=>{const exists=await tx.user.findUnique({where:{id}});if(!exists)throw new NotFoundException('Không tìm thấy tài khoản');await tx.userRole.deleteMany({where:{userId:id}});if(roles.length)await tx.userRole.createMany({data:roles.map(role=>({userId:id,roleId:role.id}))});const user=await tx.user.update({where:{id},data:{status:input.status as UserStatus},select:{id:true,email:true,status:true}});await tx.activityLog.create({data:{userId:principal.id,action:'user.permissions',entity:'user',entityId:id,detail:{status:input.status,roleSlugs:input.roleSlugs}}});return user;});}
  async customers(query:CustomerQuery) {
    const q = query.q?.trim();
    const where = q ? { OR: [{name:{contains:q}}, {phone:{contains:q}}, {email:{contains:q}}, {tags:{some:{tag:{contains:q}}}}] } : {};
    const [items,total] = await this.db.$transaction([
      this.db.customer.findMany({
        where, include: { tags: { select: { id: true, tag: true }, orderBy: { tag: 'asc' } } },
        orderBy: [{updatedAt:'desc'},{id:'desc'}], skip:(query.page-1)*query.limit, take:query.limit,
      }),
      this.db.customer.count({where}),
    ]);
    return {items,total,page:query.page,pages:Math.ceil(total/query.limit)};
  }
  async createCustomer(input:CustomerDto,principal:Principal){const phone=input.phone.replace(/\s+/g,'');try{return await this.db.$transaction(async tx=>{const customer=await tx.customer.create({data:{name:input.name.trim(),phone,email:input.email,notes:input.notes}});await tx.customerActivity.create({data:{customerId:customer.id,actorId:principal.id,kind:'created',note:'Tạo hồ sơ khách hàng'}});await tx.activityLog.create({data:{userId:principal.id,action:'customer.create',entity:'customer',entityId:customer.id}});return customer;});}catch(error){if((error as {code?:string}).code==='P2002')throw new ConflictException('Số điện thoại đã có hồ sơ khách hàng');throw error;}}
  async updateCustomer(id:string,input:CustomerDto,principal:Principal){const old=await this.db.customer.findUnique({where:{id}});if(!old)throw new NotFoundException('Không tìm thấy khách hàng');try{return await this.db.$transaction(async tx=>{const updated=await tx.customer.update({where:{id},data:{name:input.name.trim(),phone:input.phone.replace(/\s+/g,''),email:input.email,notes:input.notes}});await tx.customerActivity.create({data:{customerId:id,actorId:principal.id,kind:'updated',note:'Cập nhật hồ sơ khách hàng'}});await tx.activityLog.create({data:{userId:principal.id,action:'customer.update',entity:'customer',entityId:id,detail:{phoneChanged:old.phone!==updated.phone}}});return updated;});}catch(error){if((error as {code?:string}).code==='P2002')throw new ConflictException('Số điện thoại đã thuộc hồ sơ khác');throw error;}}
}

@Controller('admin') @UseGuards(AccessGuard,PermissionGuard)
export class AdminController {
  constructor(private service:AdminService, private posts: PostsService){}
  @Get('revision') revision(){return { revision: getAdminRevision() };}
  @Get('dashboard') @RequirePermissions('dashboard.read') dashboard(){return this.service.dashboard();}
  @Get('plates') @RequirePermissions('plates.read') plates(@Query() query:AdminQuery){return this.service.listPlates(query);}
  @Post('plates') @RequirePermissions('plates.create') createPlate(@Body() body:CreatePlateDto,@CurrentPrincipal() principal:Principal){return this.service.createPlate(body,principal);}
  @Post('plates/content-image/create') @RequirePermissions('plates.create')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  uploadNewPlateContentImage(@UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined, @CurrentPrincipal() principal: Principal) {
    return this.posts.uploadMedia(file, principal);
  }
  @Post('plates/content-image/edit') @RequirePermissions('plates.update')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  uploadPlateContentImage(@UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined, @CurrentPrincipal() principal: Principal) {
    return this.posts.uploadMedia(file, principal);
  }
  @Post('plates/bulk-update') @RequirePermissions('plates.update') bulkUpdate(@Body() body:BulkPlateDto,@CurrentPrincipal() principal:Principal){return this.service.bulkUpdatePlates(body,principal);}
  @Patch('plates/batch-edit') @RequirePermissions('plates.update') batchEdit(@Body() body:EditPlateBatchDto,@CurrentPrincipal() principal:Principal){return this.service.batchEditPlates(body.rows,principal);}
  @Post('plates/reclassify') @RequirePermissions('plates.update') reclassify(@Query('preview') preview='true',@CurrentPrincipal() principal:Principal){return this.service.reclassifyAll(preview==='true',principal);}
  @Patch('plates/:id/restore') @RequirePermissions('plates.update') restorePlate(@Param('id') id:string,@CurrentPrincipal() principal:Principal){return this.service.restorePlate(id,principal);}
  @Patch('plates/:id') @RequirePermissions('plates.update') updatePlate(@Param('id') id:string,@Body() body:UpdatePlateDto,@CurrentPrincipal() principal:Principal){return this.service.updatePlate(id,body,principal);}
  @Delete('plates/:id') @RequirePermissions('plates.delete') deletePlate(@Param('id') id:string,@CurrentPrincipal() principal:Principal){return this.service.softDeletePlate(id,principal);}
  @Get('categories') @RequirePermissions('categories.read') categories(){return this.service.categories();}
  @Post('categories') @RequirePermissions('categories.create') createCategory(@Body() body:CategoryDto){return this.service.createCategory(body);}
  @Patch('categories/:id') @RequirePermissions('categories.update') updateCategory(@Param('id') id:string,@Body() body:CategoryDto){return this.service.updateCategory(id,body);}
  @Delete('categories/:id') @RequirePermissions('categories.delete') deleteCategory(@Param('id') id:string){return this.service.deleteCategory(id);}
  @Get('banners') @RequirePermissions('banners.read') banners(){return this.service.banners();}
  @Get('banners/media') @RequirePermissions('banners.read') bannerMedia(){return this.service.bannerMedia();}
  @Post('banners/upload') @RequirePermissions('banners.create') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  uploadBanner(@UploadedFile() file:{originalname:string;buffer:Buffer;size:number}|undefined,@Query('variant') variant='desktop',@Query('position') position='HOME_TOP',@CurrentPrincipal() principal:Principal){
    const safeVariant=variant==='mobile'?'mobile':'desktop';
    const safePosition=BANNER_POSITIONS.includes(position as BannerPosition)?(position as BannerPosition):'HOME_TOP';
    return this.service.uploadBannerMedia(file,safeVariant,safePosition,principal);
  }
  @Post('banners') @RequirePermissions('banners.create') createBanner(@Body() body:BannerDto,@CurrentPrincipal() principal:Principal){return this.service.saveBanner(undefined,body,principal);}
  @Patch('banners/reorder') @RequirePermissions('banners.update') reorderBanners(@Body() body:ReorderBannersDto,@CurrentPrincipal() principal:Principal){return this.service.reorderBanners(body.items,principal);}
  @Patch('banners/:id/toggle') @RequirePermissions('banners.update') toggleBanner(@Param('id') id:string,@CurrentPrincipal() principal:Principal){return this.service.toggleBanner(id,principal);}
  @Patch('banners/:id') @RequirePermissions('banners.update') updateBanner(@Param('id') id:string,@Body() body:BannerDto,@CurrentPrincipal() principal:Principal){return this.service.saveBanner(id,body,principal);}
  @Delete('banners/:id') @RequirePermissions('banners.delete') deleteBanner(@Param('id') id:string,@CurrentPrincipal() principal:Principal){return this.service.deleteBanner(id,principal);}
  @Get('transactions') @RequirePermissions('transactions.read') transactions(){return this.service.transactions();}
  @Post('transactions') @RequirePermissions('transactions.create') createTransaction(@Body() body:CreateTransactionDto,@CurrentPrincipal() principal:Principal){return this.service.createTransaction(body,principal);}
  @Patch('transactions/:id/status') @RequirePermissions('transactions.update') updateTransaction(@Param('id') id:string,@Body() body:TransactionStatusDto,@CurrentPrincipal() principal:Principal){return this.service.updateTransaction(id,body,principal);}
  @Patch('transactions/:id/restore') @RequirePermissions('transactions.update') restoreTransaction(@Param('id') id:string,@CurrentPrincipal() principal:Principal){return this.service.updateTransaction(id,{status:'RESTORE'},principal);}
  @Get('roles') @RequirePermissions('roles.read') @UseGuards(SuperAdminGuard) roles(){return this.service.roles();}
  @Get('permissions') @RequirePermissions('roles.manage') @UseGuards(SuperAdminGuard)
  permissions() { return this.service.permissions(); }
  @Post('roles') @RequirePermissions('roles.manage') @UseGuards(SuperAdminGuard) saveRole(@Body() body:RoleDto){return this.service.saveRole(body);}
  @Post('roles/custom') @RequirePermissions('roles.manage') @UseGuards(SuperAdminGuard)
  createCustomRole(@Body() body: RoleDto) { return this.service.saveRole(body, true); }
  @Delete('roles/:slug') @RequirePermissions('roles.manage') @UseGuards(SuperAdminGuard) deleteRole(@Param('slug') slug:string){return this.service.deleteRole(slug);}
  @Get('users') @RequirePermissions('users.read') users(){return this.service.users();}
  @Post('users') @RequirePermissions('users.manage') @UseGuards(SuperAdminGuard)
  createStaffUser(@Body() body: CreateStaffUserDto, @CurrentPrincipal() principal: Principal) {
    return this.service.createStaffUser(body, principal);
  }
  @Patch('users/:id') @RequirePermissions('users.manage') @UseGuards(SuperAdminGuard) updateUser(@Param('id') id:string,@Body() body:UserAdminDto,@CurrentPrincipal() principal:Principal){return this.service.updateUser(id,body,principal);}
  @Get('customers') @RequirePermissions('customers.read') customers(@Query() query:CustomerQuery){return this.service.customers(query);}
  @Post('customers') @RequirePermissions('customers.manage') createCustomer(@Body() body:CustomerDto,@CurrentPrincipal() principal:Principal){return this.service.createCustomer(body,principal);}
  @Patch('customers/:id') @RequirePermissions('customers.manage') updateCustomer(@Param('id') id:string,@Body() body:CustomerDto,@CurrentPrincipal() principal:Principal){return this.service.updateCustomer(id,body,principal);}
  @Get('consultations') @RequirePermissions('consultations.read') consultations(@Query() query:ConsultationQuery){return this.service.listConsultations(query);}
  @Patch('consultations/:id') @RequirePermissions('consultations.update') updateConsultation(@Param('id') id:string,@Body() body:ConsultationUpdate,@CurrentPrincipal() principal:Principal){return this.service.updateConsultation(id,body,principal);}
}

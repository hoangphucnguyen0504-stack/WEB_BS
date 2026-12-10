import { Module } from '@nestjs/common';
import { PrismaService } from './prisma';
import { PlatesController, PlatesService } from './plates';
import { ConsultationsController, ConsultationsService } from './consultations';
import { AccessGuard, AuthController, AuthService, PermissionGuard, SuperAdminGuard } from './auth';
import { AdminController, AdminService } from './admin';
import { AdminOpsController, AdminOpsService } from './admin-ops';
import { AccountController, AccountService } from './account';
import { CartController, CartService } from './cart';
import { RateLimitGuard } from './rate-limit';
import { BannersController, ContentService, PublicRefController } from './content';
import { HealthController, HealthService } from './health';
import { ImportExportController, ImportExportService } from './import-export';
import { FengShuiController, FengShuiService } from './feng-shui';
import { AdminPostsController, PostsController, PostsService } from './posts';
import { RedisService } from './redis';
import { AdminSoldPlatesController, SoldPlatesController, SoldPlatesService } from './sold-plates';

@Module({
  controllers: [
    AuthController,
    AccountController,
    CartController,
    PlatesController,
    ConsultationsController,
    AdminController,
    AdminPostsController,
    AdminOpsController,
    PostsController,
    SoldPlatesController,
    AdminSoldPlatesController,
    BannersController,
    PublicRefController,
    FengShuiController,
    HealthController,
    ImportExportController,
  ],
  providers: [
    PrismaService,
    PlatesService,
    PostsService,
    SoldPlatesService,
    ConsultationsService,
    AuthService,
    AccessGuard,
    PermissionGuard,
    SuperAdminGuard,
    AdminService,
    AdminOpsService,
    AccountService,
    CartService,
    RateLimitGuard,
    ContentService,
    FengShuiService,
    HealthService,
    ImportExportService,
    RedisService,
  ],
})
export class AppModule {}

-- CreateTable
CREATE TABLE `plate_listings` (
    `id` VARCHAR(191) NOT NULL,
    `plateId` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(180) NOT NULL,
    `title` VARCHAR(220) NOT NULL,
    `summary` VARCHAR(500) NULL,
    `description` TEXT NULL,
    `coverImageUrl` VARCHAR(500) NULL,
    `status` ENUM('DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN') NOT NULL DEFAULT 'DRAFT',
    `featured` BOOLEAN NOT NULL DEFAULT false,
    `contactName` VARCHAR(120) NULL,
    `contactPhone` VARCHAR(32) NULL,
    `contactZalo` VARCHAR(32) NULL,
    `contactAddress` VARCHAR(300) NULL,
    `seoTitle` VARCHAR(220) NULL,
    `seoDescription` VARCHAR(400) NULL,
    `seoKeywords` VARCHAR(300) NULL,
    `publishedAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NULL,
    `views` INTEGER NOT NULL DEFAULT 0,
    `createdById` VARCHAR(191) NULL,
    `updatedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `plate_listings_slug_key`(`slug`),
    INDEX `plate_listings_status_deletedAt_featured_publishedAt_idx`(`status`, `deletedAt`, `featured`, `publishedAt`),
    INDEX `plate_listings_plateId_deletedAt_idx`(`plateId`, `deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plate_listing_histories` (
    `id` VARCHAR(191) NOT NULL,
    `listingId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(32) NOT NULL,
    `fromStatus` ENUM('DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN') NULL,
    `toStatus` ENUM('DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN') NULL,
    `note` VARCHAR(500) NULL,
    `snapshotJson` JSON NULL,
    `changedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `plate_listing_histories_listingId_createdAt_idx`(`listingId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `plate_listings` ADD CONSTRAINT `plate_listings_plateId_fkey` FOREIGN KEY (`plateId`) REFERENCES `license_plates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plate_listings` ADD CONSTRAINT `plate_listings_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plate_listings` ADD CONSTRAINT `plate_listings_updatedById_fkey` FOREIGN KEY (`updatedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plate_listing_histories` ADD CONSTRAINT `plate_listing_histories_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `plate_listings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plate_listing_histories` ADD CONSTRAINT `plate_listing_histories_changedById_fkey` FOREIGN KEY (`changedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill initial listings for existing live catalog plates so public visibility stays consistent
INSERT IGNORE INTO `plate_listings` (`id`, `plateId`, `slug`, `title`, `summary`, `description`, `status`, `featured`, `publishedAt`, `updatedAt`)
SELECT
  CONCAT('lst_', SUBSTRING(MD5(`id`), 1, 20)),
  `id`,
  CONCAT('tin-bien-so-', `slug`),
  CONCAT('Bán biển số đẹp ', `number`, ' – ', `province`),
  CONCAT('Biển số ', IF(`vehicleType` = 'CAR', 'ô tô', 'xe máy'), ' khu vực ', `province`, ', thông tin minh bạch, hỗ trợ tư vấn thủ tục.'),
  COALESCE(`description`, CONCAT('Biển số ', `number`, ' khu vực ', `province`, ', liên hệ để được tư vấn thủ tục hợp lệ.')),
  'PUBLISHED',
  `featured`,
  `createdAt`,
  NOW(3)
FROM `license_plates`
WHERE `deletedAt` IS NULL AND `published` = true AND `status` IN ('AVAILABLE', 'SOLD');

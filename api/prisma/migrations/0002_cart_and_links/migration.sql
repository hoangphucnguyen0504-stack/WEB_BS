-- AlterTable
ALTER TABLE `consultation_requests` ADD COLUMN `plateId` VARCHAR(191) NULL,
    ADD COLUMN `source` VARCHAR(32) NOT NULL DEFAULT 'DIRECT';

-- AlterTable
ALTER TABLE `transactions` ADD COLUMN `consultationId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `cart_items` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `plateId` VARCHAR(191) NOT NULL,
    `addedPrice` DECIMAL(15, 0) NOT NULL,
    `selected` BOOLEAN NOT NULL DEFAULT true,
    `note` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `cart_items_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `cart_items_plateId_idx`(`plateId`),
    UNIQUE INDEX `cart_items_userId_plateId_key`(`userId`, `plateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `consultation_requests_plateId_idx` ON `consultation_requests`(`plateId`);

-- CreateIndex
CREATE INDEX `transactions_consultationId_idx` ON `transactions`(`consultationId`);

-- AddForeignKey
ALTER TABLE `consultation_requests` ADD CONSTRAINT `consultation_requests_plateId_fkey` FOREIGN KEY (`plateId`) REFERENCES `license_plates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_plateId_fkey` FOREIGN KEY (`plateId`) REFERENCES `license_plates`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_consultationId_fkey` FOREIGN KEY (`consultationId`) REFERENCES `consultation_requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


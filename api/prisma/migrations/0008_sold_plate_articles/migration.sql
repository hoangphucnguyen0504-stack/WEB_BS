CREATE TABLE `sold_plate_articles` (
    `id` VARCHAR(191) NOT NULL,
    `plateId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(190) NOT NULL,
    `content` MEDIUMTEXT NOT NULL,
    `visible` BOOLEAN NOT NULL DEFAULT false,
    `publishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`),
    UNIQUE INDEX `sold_plate_articles_plateId_key` (`plateId`),
    INDEX `sold_plate_articles_visible_publishedAt_id_idx` (`visible`, `publishedAt`, `id`),
    CONSTRAINT `sold_plate_articles_plateId_fkey` FOREIGN KEY (`plateId`) REFERENCES `license_plates` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `permissions` (`id`, `key`) VALUES
    (UUID(), 'sold-plates.read'),
    (UUID(), 'sold-plates.manage'),
    (UUID(), 'sold-plates.publish')
ON DUPLICATE KEY UPDATE `key` = `permissions`.`key`;

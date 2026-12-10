-- AlterTable
ALTER TABLE `post_categories`
    ADD COLUMN `description` VARCHAR(300) NULL,
    ADD COLUMN `sortOrder` INT NOT NULL DEFAULT 0,
    ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `posts`
    ADD COLUMN `ogImageUrl` VARCHAR(500) NULL,
    ADD COLUMN `authorName` VARCHAR(120) NULL,
    ADD COLUMN `status` ENUM('DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN') NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN `featured` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `sortOrder` INT NOT NULL DEFAULT 0,
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `createdById` VARCHAR(191) NULL,
    ADD COLUMN `updatedById` VARCHAR(191) NULL,
    ADD COLUMN `deletedAt` DATETIME(3) NULL;

-- Backfill existing posts into explicit status + publishedAt
UPDATE `posts`
SET
  `status` = CASE WHEN `published` = true THEN 'PUBLISHED' ELSE 'DRAFT' END,
  `publishedAt` = CASE WHEN `published` = true THEN `createdAt` ELSE NULL END;

-- CreateIndex
CREATE INDEX `posts_status_deletedAt_featured_sortOrder_publishedAt_idx`
    ON `posts`(`status`, `deletedAt`, `featured`, `sortOrder`, `publishedAt`);

-- AddForeignKey
ALTER TABLE `posts`
    ADD CONSTRAINT `posts_createdById_fkey`
    FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `posts`
    ADD CONSTRAINT `posts_updatedById_fkey`
    FOREIGN KEY (`updatedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

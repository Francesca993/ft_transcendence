-- Set the default avatar for existing users without a custom avatar.
UPDATE "User"
SET "avatarUrl" = 'default.png'
WHERE "avatarUrl" IS NULL;

-- Make the avatar mandatory and configure its default value.
ALTER TABLE "User"
ALTER COLUMN "avatarUrl" SET NOT NULL,
ALTER COLUMN "avatarUrl" SET DEFAULT 'default.png';
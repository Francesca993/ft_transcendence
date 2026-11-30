-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN     "subjectId" TEXT,
ALTER COLUMN "entityId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "ActivityLog_subjectId_idx" ON "ActivityLog"("subjectId");

-- Move the ids of people already logged into the new column. Ids of accounts that no longer exist are dropped.
UPDATE "ActivityLog" a SET "subjectId" = u."id" FROM "User" u
WHERE a."entityType" = 'member' AND u."id" = a."entityId";

UPDATE "ActivityLog" SET "entityId" = NULL WHERE "entityType" = 'member';

UPDATE "ActivityLog" a SET "subjectId" = u."id" FROM "User" u
WHERE u."id" = a."details"->>'assigneeId';

UPDATE "ActivityLog" SET "details" = NULLIF("details" - 'assigneeId', '{}'::jsonb)
WHERE "details" ? 'assigneeId';

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

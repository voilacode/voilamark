-- AlterTable
ALTER TABLE "content_items" ADD COLUMN     "metrics" JSONB,
ADD COLUMN     "metricsAt" TIMESTAMPTZ(3);

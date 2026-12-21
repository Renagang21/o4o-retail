ALTER TABLE "trade_documents" ADD COLUMN "corrects_id" uuid;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD COLUMN "correction_reason" text;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD CONSTRAINT "trade_documents_corrects_id_trade_documents_id_fk" FOREIGN KEY ("corrects_id") REFERENCES "public"."trade_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_documents_corrects_idx" ON "trade_documents" USING btree ("corrects_id");
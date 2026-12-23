-- A returned flag can be overridden again (SRDS Table 5.5), so a flag may have several cases over
-- time. Each keeps its own signed verdict; only one case per flag may be unresolved.

-- DropIndex
DROP INDEX "escalation_case_flag_id_key";

-- CreateIndex
CREATE INDEX "escalation_case_flag_id_idx" ON "escalation_case"("flag_id");

-- CreateIndex (partial unique index, not expressible in schema.prisma)
CREATE UNIQUE INDEX "escalation_case_unresolved_flag_id_key" ON "escalation_case"("flag_id")
  WHERE "status" NOT IN ('RESOLVED', 'CLOSED');

import type { Prisma } from "@prisma/client";

// Old papers have no setting and keep their existing, publication-gated access.
export const reviewablePaperWhere = {
  OR: [{ allowPaperReview: null }, { allowPaperReview: true }],
} satisfies Prisma.AssignmentWhereInput;

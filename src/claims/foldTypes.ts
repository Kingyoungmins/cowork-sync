// The shapes the claim-fold modules share (R4-26, R4-27, X-92) — Task 8. src/board/fold.ts owns the real
// interfaces (ClaimFoldInputs, ClaimInputsResolver, ClaimFoldNeeds, ClaimRec, OwnRejection); src/claims
// re-exports them as type-only imports (erased at build), so the viewer bundling of overlapPairs.ts
// (8a Task 20) carries no fold code. The import direction keeps R4-02's order: src/board before src/claims.
export type {
  ClaimFoldInputs,
  ClaimInputsResolver,
  ClaimFoldNeeds,
  ClaimInvalidReason,
  OwnRejection,
  OwnRejectionReason,
  OpVerdict,
  ClaimRec,
  ClaimGrant,
  ClaimState,
  FoldState,
} from '../board/fold.js';

import type { TreeErrorCode } from "../source/TreeSource";

export const FEEDBACK_URL = "https://github.com/IvanStrahija/FPLTree/issues/new/choose";

/** The Worker's 503 "out of capacity" answer (daily budget for new teams), as opposed to a generic busy. */
export const isAtCapacity = (code: TreeErrorCode, message: string): boolean => code === "busy" && /capacity/i.test(message);

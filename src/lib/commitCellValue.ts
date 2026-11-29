import type { DataModel } from "./DataModel.ts";
import type { EvalContext, UniqueCache, ValidationStore } from "./ValidationStore.ts";
import type { CellAddress, CellChangeSource, CellRange, CellValue } from "./types.ts";

function evalContext(dataModel: DataModel, uniqueCache?: UniqueCache): EvalContext {
  return { getValue: (r, c) => dataModel.getValue(r, c), uniqueCache };
}

export type CommitContext = {
  dataModel: DataModel;
  validationStore: ValidationStore;
  onChange?: (event: {
    address: CellAddress;
    oldValue: CellValue;
    newValue: CellValue;
    source: CellChangeSource;
  }) => void;
  onValidationError?: (event: {
    address: CellAddress;
    value: CellValue;
    rule: NonNullable<ReturnType<ValidationStore["getValidation"]>>;
    message: string;
    source: CellChangeSource;
  }) => void;
};

/**
 * The single mutation pipeline: every write, from any source (edit,
 * dropdown, fill, or the imperative API), goes through this function.
 * Returns false only when a 'reject'-mode rule blocked the write.
 */
export function commitCellValue(
  address: CellAddress,
  value: CellValue,
  source: CellChangeSource,
  ctx: CommitContext,
): boolean {
  const { dataModel, validationStore } = ctx;
  const oldValue = dataModel.getValue(address.row, address.col);
  const result = validationStore.evaluate(address, value, evalContext(dataModel));

  if (!result.ok) {
    const rule = validationStore.getValidation(address.row, address.col);
    if (rule) {
      ctx.onValidationError?.({
        address,
        value,
        rule,
        message: result.message ?? "Invalid value",
        source,
      });
    }
    if (result.mode === "reject") {
      return false;
    }
    dataModel.setValue(address.row, address.col, value);
    dataModel.setWarning(address.row, address.col, true, result.message ?? "Invalid value");
    ctx.onChange?.({ address, oldValue, newValue: value, source });
    return true;
  }

  dataModel.setValue(address.row, address.col, value);
  dataModel.setWarning(address.row, address.col, false);
  ctx.onChange?.({ address, oldValue, newValue: value, source });
  return true;
}

/**
 * Re-evaluates existing values in `range` against the current rules and
 * syncs the warning markers. Values are never changed or rejected here,
 * so invalid existing values are flagged regardless of the rule's mode.
 */
export function revalidateRange(
  dataModel: DataModel,
  validationStore: ValidationStore,
  range: CellRange,
  uniqueCache: UniqueCache = new Map(),
): void {
  const ctx = evalContext(dataModel, uniqueCache);
  for (let r = range.start.row; r <= range.end.row; r++) {
    for (let c = range.start.col; c <= range.end.col; c++) {
      const result = validationStore.evaluate({ row: r, col: c }, dataModel.getValue(r, c), ctx);
      if (result.ok) {
        if (dataModel.hasWarning(r, c)) dataModel.setWarning(r, c, false);
      } else {
        dataModel.setWarning(r, c, true, result.message ?? "Invalid value");
      }
    }
  }
}

/**
 * Writes a value without applying 'reject' rules — used by undo/redo, which
 * must be able to restore values that the current rules would refuse. The
 * warning state is still re-evaluated so the cell shows the right marker.
 */
export function writeCellValueUnchecked(
  address: CellAddress,
  value: CellValue,
  source: CellChangeSource,
  ctx: CommitContext,
): void {
  const { dataModel, validationStore } = ctx;
  const oldValue = dataModel.getValue(address.row, address.col);
  const result = validationStore.evaluate(address, value, evalContext(dataModel));
  dataModel.setValue(address.row, address.col, value);
  dataModel.setWarning(address.row, address.col, !result.ok, result.message);
  if (oldValue !== value) ctx.onChange?.({ address, oldValue, newValue: value, source });
}

/**
 * Re-evaluates every cell that carries a rule (and so clears stale markers
 * left by removed rules via setValidation, which revalidates its own range).
 */
export function revalidateAll(dataModel: DataModel, validationStore: ValidationStore): void {
  const cache: UniqueCache = new Map();
  for (const range of validationStore.getRuleRanges()) {
    revalidateRange(dataModel, validationStore, clampRange(dataModel, range), cache);
  }
}

/**
 * After values at `addresses` changed, re-evaluates the cells their `unique`
 * rules compare against, so both halves of a duplicate pair update together.
 */
export function revalidateUniquePeers(
  dataModel: DataModel,
  validationStore: ValidationStore,
  addresses: CellAddress[],
): void {
  if (!validationStore.hasUnique()) return;
  const seen = new Set<string>();
  const cache: UniqueCache = new Map();
  for (const address of addresses) {
    for (const range of validationStore.getUniqueRangesAffectedBy(address)) {
      const k = `${range.start.row},${range.start.col},${range.end.row},${range.end.col}`;
      if (seen.has(k)) continue;
      seen.add(k);
      revalidateRange(dataModel, validationStore, clampRange(dataModel, range), cache);
    }
  }
}

/** Re-evaluates the cells covered by `unique` rules (e.g. after rows were deleted). */
export function revalidateUniqueRules(
  dataModel: DataModel,
  validationStore: ValidationStore,
): void {
  const cache: UniqueCache = new Map();
  for (const range of validationStore.getUniqueRanges()) {
    revalidateRange(dataModel, validationStore, clampRange(dataModel, range), cache);
  }
}

function clampRange(dataModel: DataModel, range: CellRange): CellRange {
  return {
    start: range.start,
    end: {
      row: Math.min(range.end.row, dataModel.rows - 1),
      col: Math.min(range.end.col, dataModel.cols - 1),
    },
  };
}

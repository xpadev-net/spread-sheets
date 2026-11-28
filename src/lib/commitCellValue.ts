import type { DataModel } from "./DataModel.ts";
import type { ValidationStore } from "./ValidationStore.ts";
import type { CellAddress, CellChangeSource, CellRange, CellValue } from "./types.ts";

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
  const result = validationStore.evaluate(address, value);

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
): void {
  for (let r = range.start.row; r <= range.end.row; r++) {
    for (let c = range.start.col; c <= range.end.col; c++) {
      const result = validationStore.evaluate({ row: r, col: c }, dataModel.getValue(r, c));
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
  const result = validationStore.evaluate(address, value);
  dataModel.setValue(address.row, address.col, value);
  dataModel.setWarning(address.row, address.col, !result.ok, result.message);
  if (oldValue !== value) ctx.onChange?.({ address, oldValue, newValue: value, source });
}

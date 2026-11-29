import "./style.css";

export { Spreadsheet } from "./Spreadsheet.tsx";
export type {
  SpreadsheetProps,
  SpreadsheetHandle,
  StructureChangeEvent,
  BeforePasteEvent,
  PasteResultEvent,
  ColumnResizeEvent,
  RowResizeEvent,
  ContextMenuEvent,
} from "./Spreadsheet.tsx";
export type {
  CellValue,
  CellAddress,
  CellRange,
  ColumnDef,
  ValidationRule,
  ValidationMode,
  ListValidationRule,
  NumberValidationRule,
  TextValidationRule,
  DateValidationRule,
  CustomValidationRule,
  CheckboxValidationRule,
  CellChangeEvent,
  ValidationErrorEvent,
  CellChangeSource,
  TextOverflowMode,
} from "./types.ts";
export { validationMessagesEn, validationMessagesJa } from "./messages.ts";
export type { ValidationMessages, LengthUnit, Charset } from "./messages.ts";

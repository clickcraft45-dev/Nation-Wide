/**
 * The admin Data export page: every table of business records, downloadable as one Excel workbook
 * with a sheet per dataset. Passwords, token hashes and stored PDFs are never exported.
 */
export type DataExportGroup = "Orders and shipping" | "People" | "Money" | "Records";

export interface DataExportDatasetDto {
  key: string;
  label: string;
  group: DataExportGroup;
  description: string;
  /**
   * Whether the date range applies: records are picked by when they were created. Lists such as
   * customers and staff are always exported whole.
   */
  dated: boolean;
  /** Rows the download will hold for the range asked about. */
  count: number;
}

export interface DataExportSummaryDto {
  datasets: DataExportDatasetDto[];
}

export interface VehicleDatasheetData {
  plate: string;
  type: string;
  brand: string;
  model: string;
  year: number;
  category: string;
  color?: string | null;
  chassis: string;
  renavam: string;
  rate: string;
  ratePeriod: string;
  mileage: number;
  status: string;
}

export interface RentalContractData {
  code: string;
  customerName: string;
  customerDocument: string;
  vehicle: string;
  plate: string;
  startDate: string;
  endDate: string;
  dailyRate: string;
  totalAmount: string;
}

/**
 * Outbound port for document generation. Returns raw PDF bytes; the caller
 * decides where to store or stream them.
 */
export interface PdfGenerator {
  vehicleDatasheet(data: VehicleDatasheetData): Promise<Buffer>;
  rentalContract(data: RentalContractData): Promise<Buffer>;
}

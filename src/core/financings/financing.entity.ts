export interface Financing {
  id: string;
  vehicleId: string;
  label: string | null;
  monthlyAmount: number;
  remainingInstallments: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

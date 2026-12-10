export const PLATE_STATUS_OPTIONS = [
  'AVAILABLE',
  'RESERVED',
  'CONSULTING',
  'TRANSACTING',
  'SOLD',
  'HIDDEN',
] as const;

export const PLATE_STATUS_LABELS: Record<string, string> = {
  AVAILABLE: 'Sẵn sàng',
  RESERVED: 'Đang giữ chỗ',
  CONSULTING: 'Đang tư vấn',
  TRANSACTING: 'Đang giao dịch',
  SOLD: 'Đã bán',
  HIDDEN: 'Đang ẩn',
};

export const CONSULTATION_STATUS_OPTIONS = [
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'CLOSED',
  'SPAM',
] as const;

export const CONSULTATION_STATUS_LABELS: Record<string, string> = {
  NEW: 'Mới',
  CONTACTED: 'Đã liên hệ',
  QUALIFIED: 'Tiềm năng',
  CLOSED: 'Đã đóng',
  SPAM: 'Thư rác',
};

export const TX_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Nháp',
  DOCUMENT_REVIEW: 'Kiểm tra hồ sơ',
  DEPOSITED: 'Đã đặt cọc',
  IN_PROGRESS: 'Đang xử lý',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  REFUNDED: 'Đã hoàn tiền',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Chờ xác nhận',
  VERIFIED: 'Đã xác nhận',
  PAID: 'Đã thanh toán',
  CONFIRMED: 'Đã xác nhận',
  COMPLETED: 'Hoàn tất',
  PROCESSED: 'Đã hoàn tiền',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy',
};

export const USER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  DISABLED: 'Đã khóa',
};

export function getPlateStatusLabel(status: string): string {
  return PLATE_STATUS_LABELS[status] ?? status;
}

export function getConsultationStatusLabel(status: string): string {
  return CONSULTATION_STATUS_LABELS[status] ?? status;
}

export function getTxStatusLabel(status: string): string {
  return TX_STATUS_LABELS[status] ?? status;
}

export function getPaymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

export function getUserStatusLabel(status: string): string {
  return USER_STATUS_LABELS[status] ?? status;
}

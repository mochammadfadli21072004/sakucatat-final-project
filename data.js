// SakuCatat Constants, Helpers & Formatting Utilities

export const DEFAULT_CATEGORIES = [
  { id: 'makanan', name: 'Makanan & Minuman', icon: 'restaurant', color: '#1E7A52', bg: '#C1E9D5', limit: 600000 },
  { id: 'transport', name: 'Transportasi', icon: 'directions_subway', color: '#2E8540', bg: '#E8F3EC', limit: 300000 },
  { id: 'hiburan', name: 'Hiburan', icon: 'sports_esports', color: '#F4A62A', bg: '#FEF6E9', limit: 200000 },
  { id: 'belanja', name: 'Belanja', icon: 'shopping_bag', color: '#3B82F6', bg: '#EFF6FF', limit: 250000 },
  { id: 'tagihan', name: 'Tagihan', icon: 'receipt_long', color: '#8B5CF6', bg: '#F5F3FF', limit: 150000 },
  { id: 'kesehatan', name: 'Kesehatan', icon: 'medical_services', color: '#EC4899', bg: '#FDF2F8', limit: 100000 },
  { id: 'pendidikan', name: 'Pendidikan', icon: 'school', color: '#06B6D4', bg: '#ECFEFF', limit: 100000 },
  { id: 'lainnya', name: 'Lainnya', icon: 'more_horiz', color: '#6B7280', bg: '#F3F4F6', limit: 50000 }
];

export const INCOME_CATEGORIES = [
  { id: 'pendapatan', name: 'Gaji / Pemasukan', icon: 'payments', color: '#00603d', bg: '#C1E9D5' },
  { id: 'freelance', name: 'Freelance / Usaha', icon: 'work', color: '#1E7A52', bg: '#E8F3EC' },
  { id: 'bonus', name: 'Bonus / Hadiah', icon: 'redeem', color: '#F4A62A', bg: '#FEF6E9' },
  { id: 'investasi', name: 'Hasil Investasi', icon: 'trending_up', color: '#3B82F6', bg: '#EFF6FF' }
];

export const CATEGORY_ICON_CHOICES = [
  'restaurant', 'directions_subway', 'sports_esports', 'shopping_bag',
  'receipt_long', 'medical_services', 'school', 'pets',
  'home', 'coffee', 'flight', 'savings', 'work', 'more_horiz'
];

export const CATEGORY_COLOR_CHOICES = [
  { color: '#1E7A52', bg: '#C1E9D5', label: 'Hijau Saku' },
  { color: '#3B82F6', bg: '#EFF6FF', label: 'Biru' },
  { color: '#F4A62A', bg: '#FEF6E9', label: 'Kuning' },
  { color: '#8B5CF6', bg: '#F5F3FF', label: 'Ungu' },
  { color: '#EC4899', bg: '#FDF2F8', label: 'Pink' },
  { color: '#06B6D4', bg: '#ECFEFF', label: 'Cyan' }
];

const MONTHS_ID_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const MONTHS_ID_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
];

export function getCurrentMonthPrefix(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getTodayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMonthLabel(ym, short = false) {
  if (!ym || !ym.includes('-')) return ym || '';
  const [y, m] = ym.split('-').map(Number);
  const arr = short ? MONTHS_ID_SHORT : MONTHS_ID_FULL;
  return `${arr[(m - 1 + 12) % 12]} ${y}`;
}

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return getCurrentMonthPrefix(d);
}

export function formatDateID(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${MONTHS_ID_SHORT[m - 1]} ${y}`;
}

export function getDaysLeftInMonth(ym, now = new Date()) {
  const [y, m] = ym.split('-').map(Number);
  const totalDays = new Date(y, m, 0).getDate();
  const currentYm = getCurrentMonthPrefix(now);
  if (ym === currentYm) {
    return Math.max(1, totalDays - now.getDate() + 1);
  }
  if (ym < currentYm) {
    return 1; // Completed month: avoid divide by zero
  }
  return totalDays;
}

export function getElapsedDaysInMonth(ym, now = new Date()) {
  const [y, m] = ym.split('-').map(Number);
  const totalDays = new Date(y, m, 0).getDate();
  const currentYm = getCurrentMonthPrefix(now);
  if (ym === currentYm) {
    return Math.max(1, now.getDate());
  }
  return totalDays;
}

export function formatIDR(num, withPrefix = true) {
  if (num === null || num === undefined || isNaN(num)) num = 0;
  const isNeg = num < 0;
  const abs = Math.abs(Math.round(num));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (!withPrefix) return (isNeg ? '-' : '') + formatted;
  return (isNeg ? '-Rp ' : 'Rp ') + formatted;
}

export function generateInitialsAvatar(name = 'SakuCatat') {
  const initials = (name || 'SC')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || '')
    .join('') || 'SC';
  const palette = ['#00603d', '#1e7a52', '#2e8540', '#0284c7', '#7c3aed', '#db2777', '#d97706'];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const bg = palette[hash % palette.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="64" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="48" font-weight="700">${initials}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

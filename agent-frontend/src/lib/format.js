export const n = (value) => Number(value ?? 0).toLocaleString();
export const dateTime = (value) => value ? new Date(value).toLocaleString() : '—';
export const dateShort = (value) => value ? new Date(value).toLocaleDateString() : '—';
export const titleCase = (value = '') => String(value).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const initials = (value = 'Agent') => value.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();

export function slaState(ticket) {
  const now = Date.now();
  const firstDue = ticket.first_response_due_at ? new Date(ticket.first_response_due_at).getTime() : null;
  const resolutionDue = ticket.resolution_due_at ? new Date(ticket.resolution_due_at).getTime() : null;
  const due = [firstDue, resolutionDue].filter(Number.isFinite).filter(x => x > 0).sort((a,b) => a-b)[0];
  if (ticket.first_response_breached || ticket.resolution_breached) return 'breached';
  if (!due) return '—';
  if (due < now) return 'breached';
  if (due - now < 60 * 60 * 1000) return 'at risk';
  return 'on track';
}

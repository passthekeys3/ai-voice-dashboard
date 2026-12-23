/** Results that call analysis can give a call. Kept free of other imports: the browser loads this. */
export const KPI_OUTCOMES = [
    'appointment_booked',
    'info_requested',
    'objection_raised',
    'callback_requested',
    'sale_completed',
    'no_outcome',
] as const;

export const OUTCOME_LABELS: Record<(typeof KPI_OUTCOMES)[number], string> = {
    appointment_booked: 'Appointment booked',
    info_requested: 'Info requested',
    objection_raised: 'Objection raised',
    callback_requested: 'Callback requested',
    sale_completed: 'Sale completed',
    no_outcome: 'No outcome',
};

'use client';

import { useState } from 'react';
import { XCircle, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cancelAppointment } from '@/lib/firebase/appointments';
import { createClientCredit } from '@/lib/firebase/clientCredits';
import { Appointment } from '@/lib/types/appointment';
import { CANCELLATION_HOURS } from '@/lib/utils/cancellationPolicy';

interface Props {
    appointment: Appointment;
    clientId: string;
    clientName: string;
    onCancelled: () => void;
}

const HOURS_THRESHOLD = CANCELLATION_HOURS;

// Fecha y hora límite para cancelar sin perder la seña (ej: "lunes 30/11 a las 16:00 hs")
function deadlineText(date: string, time: string): string {
    const [year, month, day] = date.split('-').map(Number);
    const [h, m] = time.split(':').map(Number);
    const d = new Date(year, month - 1, day, h, m);
    d.setHours(d.getHours() - HOURS_THRESHOLD);
    const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dias[d.getDay()]} ${dd}/${mm} a las ${hh}:${mi} hs`;
}

function hoursUntilAppointment(date: string, time: string): number {
    // new Date('YYYY-MM-DD') se interpreta en UTC: en Argentina (UTC-3) cae el día anterior a
    // las 21:00 y setHours() después movía la hora al día equivocado, restando 24 hs de más
    // (un cliente que cancelaba con 43 hs figuraba con 19 hs y perdía la seña). Se arma la
    // fecha en hora local, igual que CancelAppointmentDialog.
    const [year, month, day] = date.split('-').map(Number);
    const [h, m] = time.split(':').map(Number);
    const aptDate = new Date(year, month - 1, day, h, m);
    return (aptDate.getTime() - Date.now()) / (1000 * 60 * 60);
}

export function ClientCancelButton({ appointment, clientId, clientName, onCancelled }: Props) {
    const [confirming, setConfirming] = useState(false);
    const [loading, setLoading] = useState(false);

    const hoursLeft = hoursUntilAppointment(appointment.date, appointment.time);
    const keepDeposit = hoursLeft >= HOURS_THRESHOLD;
    const depositPaid = (appointment.payments || []).reduce((s, p) => s + p.amount, 0);

    const handleCancel = async () => {
        setLoading(true);
        try {
            await cancelAppointment(appointment.id, {
                action: depositPaid > 0 ? (keepDeposit ? 'retain' : 'forfeit') : 'none',
                amount: depositPaid,
            });

            if (depositPaid > 0) {
                await createClientCredit({
                    clientId,
                    clientName,
                    amount: depositPaid,
                    reason: 'cancelled_appointment',
                    status: keepDeposit ? 'available' : 'forfeited',
                    sourceAppointmentId: appointment.id,
                    sourceAppointmentDate: appointment.date,
                    sourceTreatmentName: appointment.treatment,
                    notes: keepDeposit
                        ? `Cancelada por el cliente con más de ${HOURS_THRESHOLD} horas de anticipación. Seña disponible como crédito.`
                        : `Cancelada por el cliente con menos de ${HOURS_THRESHOLD} horas de anticipación. Seña perdida.`,
                });
            }

            toast.success(
                depositPaid === 0
                    ? 'Turno cancelado.'
                    : keepDeposit
                    ? 'Turno cancelado. Tu seña quedó como crédito para usar en otro turno.'
                    : `Turno cancelado. La seña no puede devolverse por cancelar con menos de ${HOURS_THRESHOLD} horas.`,
                { duration: 6000 }
            );
            onCancelled();
        } catch (err) {
            console.error('[ClientCancelButton] Error:', err);
            toast.error('No se pudo cancelar el turno. Intentá de nuevo.');
        } finally {
            setLoading(false);
            setConfirming(false);
        }
    };

    if (!confirming) {
        return (
            <div className="mt-2">
                <button
                    onClick={() => setConfirming(true)}
                    className="text-[11px] text-red-400 hover:text-red-600 font-bold flex items-center gap-1 transition-colors"
                >
                    <XCircle className="w-3.5 h-3.5" /> Cancelar turno
                </button>
                <p className="mt-1 text-[10px] text-gray-400">
                    {keepDeposit
                        ? `Podés cancelar sin perder la seña hasta el ${deadlineText(appointment.date, appointment.time)} (${HOURS_THRESHOLD} h antes).`
                        : `Ya pasó el plazo para cancelar sin perder la seña (${HOURS_THRESHOLD} h antes del turno).`}
                </p>
            </div>
        );
    }

    return (
        <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl space-y-2 animate-in slide-in-from-top-2">
            <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <div className="text-xs text-red-700 space-y-1">
                    <p className="font-bold">¿Confirmás la cancelación?</p>
                    {depositPaid > 0 ? (
                        keepDeposit ? (
                            <p>Cancelás con más de {HOURS_THRESHOLD} horas de anticipación. Tu seña de <strong>${depositPaid.toLocaleString('es-AR')}</strong> quedará como <strong>crédito a tu favor</strong> para usar en otro turno.</p>
                        ) : (
                            <p>Cancelás con <strong>menos de {HOURS_THRESHOLD} horas</strong>. La seña de <strong>${depositPaid.toLocaleString('es-AR')}</strong> <strong>se pierde</strong> según la política de cancelación.</p>
                        )
                    ) : (
                        <p>El turno será cancelado.</p>
                    )}
                </div>
            </div>
            <div className="flex gap-2">
                <button
                    onClick={handleCancel}
                    disabled={loading}
                    className="flex-1 bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-xs font-bold py-2 rounded-lg flex items-center justify-center gap-1 transition-colors"
                >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                    Sí, cancelar
                </button>
                <button
                    onClick={() => setConfirming(false)}
                    disabled={loading}
                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2 rounded-lg transition-colors"
                >
                    No, mantener
                </button>
            </div>
        </div>
    );
}

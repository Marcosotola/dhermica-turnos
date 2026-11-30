'use client';

import { MessageCircle, Phone } from 'lucide-react';
import { Appointment } from '@/lib/types/appointment';
import { CANCELLATION_HOURS } from '@/lib/utils/cancellationPolicy';
import { DHERMICA_PHONE_DISPLAY, DHERMICA_PHONE_TEL, whatsappUrl } from '@/lib/constants/contact';

interface Props {
    appointment: Appointment;
    clientName: string;
}

// Fecha y hora límite para cancelar sin perder la seña (ej: "lunes 30/11 a las 16:00 hs").
// La fecha se arma en hora local: new Date('YYYY-MM-DD') se interpreta en UTC y en Argentina
// cae el día anterior.
function deadline(date: string, time: string): { text: string; passed: boolean } {
    const [year, month, day] = date.split('-').map(Number);
    const [h, m] = time.split(':').map(Number);
    const d = new Date(year, month - 1, day, h, m);
    d.setHours(d.getHours() - CANCELLATION_HOURS);
    const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return { text: `${dias[d.getDay()]} ${dd}/${mm} a las ${hh}:${mi} hs`, passed: d.getTime() <= Date.now() };
}

/**
 * El cliente no puede cancelar su turno desde la app: para cancelar o reprogramar tiene que
 * comunicarse con Dhermica por WhatsApp o teléfono, y el personal lo cancela desde la agenda.
 */
export function ClientCancelContact({ appointment, clientName }: Props) {
    const { text, passed } = deadline(appointment.date, appointment.time);
    const [y, mo, d] = appointment.date.split('-');
    const message =
        `Hola! Quiero cancelar/reprogramar mi turno de ${appointment.treatment} ` +
        `del ${d}/${mo}/${y} a las ${appointment.time} hs. Soy ${clientName}.`;

    return (
        <div className="mt-3 p-3 bg-gray-50 border border-gray-100 rounded-xl space-y-2">
            <p className="text-[11px] text-gray-600">
                <span className="font-bold">¿Necesitás cancelar o reprogramar?</span> Comunicate con nosotros por WhatsApp o teléfono.
            </p>
            <p className="text-[10px] text-gray-400">
                {passed
                    ? `Ya pasó el plazo para cancelar sin perder la seña (${CANCELLATION_HOURS} h antes del turno).`
                    : `Para no perder la seña, avisanos hasta el ${text} (${CANCELLATION_HOURS} h antes).`}
            </p>
            <div className="flex gap-2">
                <a
                    href={whatsappUrl(message)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-[#25D366] hover:bg-[#1ebe5b] text-white text-xs font-bold py-2 rounded-lg flex items-center justify-center gap-1 transition-colors"
                >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
                <a
                    href={`tel:${DHERMICA_PHONE_TEL}`}
                    className="flex-1 bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 text-xs font-bold py-2 rounded-lg flex items-center justify-center gap-1 transition-colors"
                    aria-label={`Llamar al ${DHERMICA_PHONE_DISPLAY}`}
                >
                    <Phone className="w-3.5 h-3.5" /> Llamar
                </a>
            </div>
        </div>
    );
}

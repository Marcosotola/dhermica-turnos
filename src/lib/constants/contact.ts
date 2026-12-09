/**
 * Contacto de Dhermica. El cliente no cancela turnos desde la app: tiene que comunicarse
 * por WhatsApp o teléfono con estos datos.
 */
export const DHERMICA_WHATSAPP = '5493513908626'; // formato wa.me (sin + ni espacios)
export const DHERMICA_PHONE_TEL = '+5493513908626'; // para links tel:
export const DHERMICA_PHONE_DISPLAY = '351 390-8626';

export function whatsappUrl(message: string): string {
    return `https://wa.me/${DHERMICA_WHATSAPP}?text=${encodeURIComponent(message)}`;
}

/**
 * Autoturno (el cliente reserva solo con el asistente de IA en /reservar).
 * Apagado por ahora: la disponibilidad real de profesionales, salas y aparatos no siempre
 * coincide con lo que el asistente ofrece. Mientras esté en false, todos los botones de
 * "Reservar" llevan a WhatsApp y /api/booking/chat no acepta reservas.
 * Para volver a activarlo, poner true.
 */
export const AUTOTURNO_ACTIVO = false;

export const MENSAJE_PEDIR_TURNO = 'Hola! Me gustaría sacar un turno.';

export function pedirTurnoWhatsappUrl(): string {
    return whatsappUrl(MENSAJE_PEDIR_TURNO);
}

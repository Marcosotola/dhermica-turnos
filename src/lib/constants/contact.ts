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

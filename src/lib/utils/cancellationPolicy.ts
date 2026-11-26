/**
 * Política de cancelación de Dhermica (desde el 25/11/2026): se puede cancelar sin perder la
 * seña hasta 48 h antes del turno. Después se pierde. El turno no se cancela solo si no se
 * paga la seña: el cliente tiene que pagarla para confirmar o avisar que cancela.
 * Los tratamientos guardan la misma regla en `cancellationPolicy` (la usa el diálogo de
 * cancelación del personal y los WhatsApp de n8n); este valor es el de la pantalla del
 * cliente, la página de pago, el chat de reservas y el valor inicial de un tratamiento nuevo.
 */
export const CANCELLATION_HOURS = 48;

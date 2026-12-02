import { ChannelType } from '../ai-process/dto/ai-inbound-payload.dto';
import { ConversationState } from '../ai-process/types/conversation-state.type';

// Textos que el asistente envia al ciudadano. Se centralizan para mantener un tono
// consistente (cercano, en voseo rioplatense) en todos los estados de la conversacion.

const CLAIM_REQUEST =
  'contame qué problema querés reportar, la dirección (calle y altura) y tu DNI o correo electrónico. Podés mandarlo todo en un mismo mensaje.';
const CLAIM_EXAMPLE =
  'Por ejemplo: "Luminaria apagada en San Martín 450, DNI 30123456".';

export const WHATSAPP_TRACKING_HINT =
  'Si ya tenés un reclamo, escribí ESTADO seguido del código (por ejemplo: ESTADO REC-ABC123) y te cuento cómo va.';

type ClaimDraft = Pick<ConversationState, 'correo' | 'dni' | 'problema' | 'direccion'>;

function withTrackingHint(text: string, channel: ChannelType): string {
  return channel === ChannelType.WHATSAPP
    ? `${text}\n\n${WHATSAPP_TRACKING_HINT}`
    : text;
}

function quote(value: string, max = 60): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return `"${clean.length > max ? `${clean.slice(0, max - 1)}…` : clean}"`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

function hasAnyClaimData(draft: ClaimDraft): boolean {
  return Boolean(draft.correo || draft.dni || draft.problema || draft.direccion);
}

function missingQuestion(draft: ClaimDraft): string {
  const missing: string[] = [];
  if (!draft.problema) missing.push('qué problema querés reportar');
  if (!draft.direccion) missing.push('la dirección (calle y altura, o una esquina)');
  if (!draft.correo && !draft.dni) missing.push('tu DNI o correo electrónico');

  if (missing.length === 0) return '';
  if (missing.length > 1) return `Para registrarlo me falta saber ${joinList(missing)}.`;
  if (!draft.problema) return '¿Qué problema querés reportar? Contámelo en pocas palabras.';
  if (!draft.direccion) return '¿En qué dirección está el problema? Indicame calle y altura, o una esquina.';
  return 'Para registrarlo solo me falta tu DNI o correo electrónico.';
}

function knownDataSummary(draft: ClaimDraft): string {
  const known: string[] = [];
  if (draft.problema) known.push(`el problema (${quote(draft.problema)})`);
  if (draft.direccion) known.push(`la dirección (${quote(draft.direccion)})`);
  if (draft.dni) known.push('tu DNI');
  else if (draft.correo) known.push('tu correo');
  return known.length ? `Ya tengo ${joinList(known)}.` : '';
}

export const ConversationMessages = {
  welcome(channel: ChannelType, claimIntent = false): string {
    const opening = claimIntent
      ? '¡Hola! Claro, te ayudo con eso.'
      : '¡Hola! Soy el asistente de reclamos del municipio.';
    return withTrackingHint(
      `${opening} Para registrar un reclamo, ${CLAIM_REQUEST}\n${CLAIM_EXAMPLE}`,
      channel,
    );
  },

  // Saludo en medio de una carga: retoma lo que ya se tenia en lugar de empezar de cero.
  resumeDraft(draft: ClaimDraft, channel: ChannelType): string {
    if (!hasAnyClaimData(draft)) return ConversationMessages.welcome(channel);
    return `¡Hola! Sigamos con tu reclamo. ${knownDataSummary(draft)} ${missingQuestion(draft)}`.trim();
  },

  missingData(draft: ClaimDraft): string {
    return `Gracias. ${knownDataSummary(draft)} ${missingQuestion(draft)}`
      .replace(/\s+/g, ' ')
      .trim();
  },

  // Respuesta a "ok", "gracias" o "?" mientras se cargan datos: recuerda que se necesita.
  pendingReminder(draft: ClaimDraft): string {
    if (!hasAnyClaimData(draft)) {
      return `Sigo acá. Para registrar un reclamo, ${CLAIM_REQUEST}`;
    }
    return `Sigo acá. ${missingQuestion(draft)}`;
  },

  rephrase(draft: ClaimDraft): string {
    return hasAnyClaimData(draft)
      ? `Perdón, no llegué a entender tu mensaje. ${missingQuestion(draft)}`
      : `Perdón, no llegué a entender tu mensaje. Para registrar un reclamo, ${CLAIM_REQUEST}\n${CLAIM_EXAMPLE}`;
  },

  outOfServiceArea(serviceArea: string): string {
    return `La dirección que me pasaste parece estar fuera de ${serviceArea}, y solo podemos recibir reclamos dentro del municipio. ¿Me la pasás de nuevo? Si es en ${serviceArea}, sumá calle y altura o una esquina para ubicarla mejor.`;
  },

  categoryUnavailable(availableCategories: string[]): string {
    const options = availableCategories.length
      ? ` Sí podemos ayudarte con reclamos de: ${joinList(availableCategories)}.`
      : '';
    return `Por ahora no podemos recibir ese tipo de reclamo por este canal.${options} Si querés, contame otro problema.`;
  },

  creationFailed(): string {
    return 'Tengo todos tus datos, pero no pude registrar el reclamo por un problema técnico. Escribime de nuevo en unos minutos (alcanza con un "listo") y lo vuelvo a intentar.';
  },

  claimCreated(
    trackingCode: string,
    data: { problema?: string; direccion?: string },
    channel: ChannelType,
  ): string {
    const details = [
      `Código de seguimiento: ${trackingCode}`,
      data.problema ? `Problema: ${data.problema}` : '',
      data.direccion ? `Dirección: ${data.direccion}` : '',
    ].filter(Boolean);
    const followup =
      channel === ChannelType.WHATSAPP
        ? `Cuando haya novedades te avisamos por acá. También podés escribirme ESTADO ${trackingCode} cuando quieras para ver cómo va.`
        : 'Guardá el código para consultar cómo avanza.';
    return `¡Listo! Registramos tu reclamo.\n\n${details.join('\n')}\n\n${followup}`;
  },

  closedGreeting(state: ConversationState, channel: ChannelType): string {
    const code = state.lastTrackingCode;
    const identity = state.dni || state.correo;
    const request = identity
      ? `contame qué problema querés reportar y la dirección (calle y altura). Uso los mismos datos de contacto de la vez anterior.`
      : CLAIM_REQUEST;
    const text = `¡Hola de nuevo! Si querés registrar otro reclamo, ${request}`;
    if (channel !== ChannelType.WHATSAPP) return text;
    return code
      ? `${text}\n\nPara ver cómo va tu último reclamo, escribí ESTADO ${code}.`
      : withTrackingHint(text, channel);
  },

  closedRestart(state: ConversationState): string {
    const identity = state.dni || state.correo;
    return identity
      ? 'Perfecto, registremos un nuevo reclamo. Contame qué problema querés reportar y la dirección (calle y altura). Uso los mismos datos de contacto de la vez anterior.'
      : `Perfecto, registremos un nuevo reclamo. ${CLAIM_REQUEST.charAt(0).toUpperCase()}${CLAIM_REQUEST.slice(1)}`;
  },

  closedCourtesy(): string {
    return '¡De nada! Si necesitás algo más, escribime por acá.';
  },

  closedHelp(state: ConversationState, channel: ChannelType): string {
    const code = state.lastTrackingCode;
    const lines = [
      code ? `Tu reclamo ${code} ya está registrado.` : 'Tu reclamo ya está registrado.',
      channel === ChannelType.WHATSAPP && code
        ? `Para ver cómo va, escribí ESTADO ${code}.`
        : '',
      'Si querés registrar otro reclamo, contame qué problema hay y la dirección.',
    ].filter(Boolean);
    return lines.join(' ');
  },
};

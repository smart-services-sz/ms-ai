import { Injectable } from '@nestjs/common';
import { AiInboundPayloadDto } from '../../ai-process/dto/ai-inbound-payload.dto';
import { PendingClaimField } from '../../ai-process/ai-interpreter.service';
import {
  ConversationPhase,
  ConversationState,
} from '../../ai-process/types/conversation-state.type';
import { ConversationStateSupportService } from '../conversation-state-support.service';
import { ConversationMessages } from '../conversation-messages';
import {
  ConversationStateHandler,
  ConversationStateHandlerResult,
} from './conversation-state-handler.interface';

@Injectable()
export class CollectingClaimDataState implements ConversationStateHandler {
  constructor(private readonly support: ConversationStateSupportService) {}

  canHandle(phase: ConversationPhase): boolean {
    return phase === 'collecting_claim_data';
  }

  async handle(
    payload: AiInboundPayloadDto,
    state: ConversationState,
  ): Promise<ConversationStateHandlerResult> {
    const text = payload.consolidatedText;
    const withUserMessage: ConversationState = {
      ...state,
      mensajes: [
        ...(state.mensajes || []),
        this.support.makeMensaje('usuario', text),
      ],
      updatedAt: new Date().toISOString(),
    };

    if (this.support.isGreetingMessage(text)) {
      return this.reply(
        payload,
        withUserMessage,
        'greeting_guidance',
        ConversationMessages.resumeDraft(state, payload.channel),
      );
    }

    if (this.support.isCourtesyMessage(text) || this.support.isNudgeMessage(text)) {
      // Si un intento de alta fallo por un problema tecnico, un "listo" lo reintenta.
      if (this.isComplete(state)) {
        return this.createClaim(payload, withUserMessage);
      }
      return this.reply(
        payload,
        withUserMessage,
        'awaiting_user_data',
        ConversationMessages.pendingReminder(state),
      );
    }

    if (this.support.isClaimIntentOnly(text) && !this.hasAnyData(state)) {
      return this.reply(
        payload,
        withUserMessage,
        'awaiting_user_data',
        ConversationMessages.welcome(payload.channel, true),
      );
    }

    const parsed = await this.support.parseClaimText(
      text,
      payload.contactKey,
      { pendingFields: this.pendingFields(state) },
    );

    const mergedState: ConversationState = {
      ...withUserMessage,
      correo: parsed.correo || state.correo,
      dni: parsed.dni || state.dni,
      problema: parsed.problema || state.problema,
      direccion: parsed.direccion || state.direccion,
      categoria: parsed.categoria || state.categoria,
      prioridad: parsed.prioridad || state.prioridad,
    };

    const hasIdentity = Boolean(mergedState.correo || mergedState.dni);
    const hasProblema = Boolean(mergedState.problema);
    const hasDireccion = Boolean(mergedState.direccion);
    const missingFields = this.support.computeMissingFields(
      hasIdentity,
      hasProblema,
      hasDireccion,
    );

    if (!parsed.understood || parsed.confidence < 0.35) {
      return this.reply(
        payload,
        mergedState,
        'needs_rephrase',
        ConversationMessages.rephrase(mergedState),
        { missingFields },
      );
    }

    if (!hasIdentity || !hasProblema || !hasDireccion) {
      return this.reply(
        payload,
        mergedState,
        'missing_required_data',
        ConversationMessages.missingData(mergedState),
        {
          missingFields,
          extractedData: {
            correo: mergedState.correo,
            dni: mergedState.dni,
            problema: mergedState.problema,
            direccion: mergedState.direccion,
          },
        },
      );
    }

    return this.createClaim(payload, mergedState);
  }

  private async createClaim(
    payload: AiInboundPayloadDto,
    mergedState: ConversationState,
  ): Promise<ConversationStateHandlerResult> {
    const claimCreation = await this.support.createClaim(payload, mergedState);

    if (!claimCreation.success) {
      if ('addressOutOfServiceArea' in claimCreation && claimCreation.addressOutOfServiceArea) {
        return this.reply(
          payload,
          { ...mergedState, direccion: undefined },
          'address_out_of_service_area',
          ConversationMessages.outOfServiceArea(claimCreation.serviceArea),
        );
      }

      const extractedData = {
        correo: mergedState.correo,
        dni: mergedState.dni,
        problema: mergedState.problema,
        direccion: mergedState.direccion,
      };

      if (claimCreation.categoryUnavailable) {
        // Se descarta el problema para que la proxima respuesta corta se tome como el nuevo problema.
        return this.reply(
          payload,
          { ...mergedState, problema: undefined, categoria: undefined },
          'category_not_enabled',
          ConversationMessages.categoryUnavailable(claimCreation.availableCategories ?? []),
          { extractedData, error: claimCreation.error },
        );
      }

      return this.reply(
        payload,
        mergedState,
        'claim_creation_failed',
        ConversationMessages.creationFailed(),
        { extractedData, error: claimCreation.error, shouldAskAgain: false },
      );
    }

    const { reclamo } = claimCreation;
    const confirmationMessage = ConversationMessages.claimCreated(
      reclamo.trackingCode,
      { problema: mergedState.problema, direccion: reclamo.data.direccion },
      payload.channel,
    );
    const finalState = this.support.appendAsistente(
      { ...mergedState, phase: 'closed', lastTrackingCode: reclamo.trackingCode },
      confirmationMessage,
    );

    return {
      state: finalState,
      response: {
        correlationId: payload.correlationId,
        contactKey: payload.contactKey,
        status: 'claim_created',
        shouldAskAgain: false,
        assistantMessage: confirmationMessage,
        reclamo: {
          reclamoId: reclamo.reclamoId,
          trackingCode: reclamo.trackingCode,
          status: reclamo.status,
          createdAt: reclamo.createdAt,
        },
        geolocation: {
          lat: reclamo.data.lat,
          lng: reclamo.data.lng,
        },
        extractedData: {
          correo: finalState.correo,
          dni: finalState.dni,
          problema: finalState.problema,
          direccion: reclamo.data.direccion,
          categoria: finalState.categoria || 'otros',
          prioridad: finalState.prioridad || 'media',
        },
        state: finalState,
      },
    };
  }

  private reply(
    payload: AiInboundPayloadDto,
    state: ConversationState,
    status: string,
    assistantMessage: string,
    extra: Record<string, unknown> & { shouldAskAgain?: boolean } = {},
  ): ConversationStateHandlerResult {
    const { shouldAskAgain = true, ...rest } = extra;
    const nextState = this.support.appendAsistente(state, assistantMessage);
    return {
      state: nextState,
      response: {
        correlationId: payload.correlationId,
        contactKey: payload.contactKey,
        status,
        shouldAskAgain,
        assistantMessage,
        ...rest,
        state: nextState,
      },
    };
  }

  private hasAnyData(state: ConversationState): boolean {
    return Boolean(state.correo || state.dni || state.problema || state.direccion);
  }

  private isComplete(state: ConversationState): boolean {
    return Boolean((state.correo || state.dni) && state.problema && state.direccion);
  }
  // Solo hay campos "pendientes" si ya se recibio parte del reclamo: en ese caso el
  // asistente pidio datos puntuales y la respuesta del ciudadano puede ser corta.
  private pendingFields(state: ConversationState): PendingClaimField[] | undefined {
    const hasIdentity = Boolean(state.correo || state.dni);
    if (!hasIdentity && !state.problema && !state.direccion) {
      return undefined;
    }

    const pending: PendingClaimField[] = [];
    if (!hasIdentity) pending.push('identidad');
    if (!state.problema) pending.push('problema');
    if (!state.direccion) pending.push('direccion');
    return pending.length ? pending : undefined;
  }
}

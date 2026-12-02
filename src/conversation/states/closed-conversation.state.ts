import { Injectable } from '@nestjs/common';
import { AiInboundPayloadDto } from '../../ai-process/dto/ai-inbound-payload.dto';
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
import { CollectingClaimDataState } from './collecting-claim-data.state';

@Injectable()
export class ClosedConversationState implements ConversationStateHandler {
  constructor(
    private readonly support: ConversationStateSupportService,
    private readonly collectingState: CollectingClaimDataState,
  ) {}

  canHandle(phase: ConversationPhase): boolean {
    return phase === 'closed';
  }

  async handle(
    payload: AiInboundPayloadDto,
    state: ConversationState,
  ): Promise<ConversationStateHandlerResult> {
    const text = payload.consolidatedText;

    if (this.support.isGreetingMessage(text)) {
      return this.startNewClaim(
        payload,
        state,
        'conversation_reopened_by_greeting',
        ConversationMessages.closedGreeting(state, payload.channel),
      );
    }

    if (this.support.isClaimIntentOnly(text)) {
      return this.startNewClaim(
        payload,
        state,
        'conversation_restarted',
        ConversationMessages.closedRestart(state),
      );
    }

    if (
      this.support.shouldRestartAfterClosure(text) ||
      this.support.looksLikeClaimContent(text)
    ) {
      // El mensaje ya trae un reclamo nuevo: se procesa sin pedir los datos otra vez.
      return this.collectingState.handle(payload, this.newDraft(payload, state, []));
    }

    const assistantMessage = this.support.isCourtesyMessage(text)
      ? ConversationMessages.closedCourtesy()
      : ConversationMessages.closedHelp(state, payload.channel);
    const closedState: ConversationState = {
      ...state,
      mensajes: [
        ...(state.mensajes || []),
        this.support.makeMensaje('usuario', text),
        this.support.makeMensaje('asistente', assistantMessage),
      ].slice(-40),
      updatedAt: new Date().toISOString(),
    };

    return {
      state: closedState,
      response: {
        correlationId: payload.correlationId,
        contactKey: payload.contactKey,
        status: 'conversation_closed_no_action',
        shouldAskAgain: false,
        assistantMessage,
        state: closedState,
      },
    };
  }

  private startNewClaim(
    payload: AiInboundPayloadDto,
    state: ConversationState,
    status: string,
    assistantMessage: string,
  ): ConversationStateHandlerResult {
    const newState = this.newDraft(payload, state, [
      this.support.makeMensaje('usuario', payload.consolidatedText),
      this.support.makeMensaje('asistente', assistantMessage),
    ]);

    return {
      state: newState,
      response: {
        correlationId: payload.correlationId,
        contactKey: payload.contactKey,
        status,
        shouldAskAgain: true,
        assistantMessage,
        state: newState,
      },
    };
  }

  // Nuevo borrador: conserva solo los datos de contacto del reclamo anterior.
  private newDraft(
    payload: AiInboundPayloadDto,
    state: ConversationState,
    mensajes: ConversationState['mensajes'],
  ): ConversationState {
    return {
      contactKey: payload.contactKey,
      phase: 'collecting_claim_data',
      greeted: true,
      correo: state.correo,
      dni: state.dni,
      lastTrackingCode: state.lastTrackingCode,
      mensajes,
      updatedAt: new Date().toISOString(),
    };
  }
}
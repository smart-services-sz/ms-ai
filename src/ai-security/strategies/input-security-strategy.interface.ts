export type InputValidationContext = {
  // true cuando el mensaje responde a un pedido puntual de datos del asistente
  // (ej: "zanja tapada" tras "me falta el problema"), por lo que puede ser corto.
  isFollowUp?: boolean;
};

export interface InputSecurityStrategy {
  validate(input: string, clientId?: string, context?: InputValidationContext): void;
}

export const INPUT_SECURITY_STRATEGIES = 'INPUT_SECURITY_STRATEGIES';

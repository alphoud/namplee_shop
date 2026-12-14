import type { Locale } from '@/modules/shared'

export const DEFAULT_TEMPLATES_FR: Readonly<
  Record<string, { readonly subject: string; readonly body: string }>
> = {
  'order.received': {
    subject: "Namp'lee — Confirmation de votre commande {{order_number}}",
    body: 'Jërëjëf {{buyer_first_name}} ! Nous avons bien reçu votre commande {{order_number}} ({{total}}). Dernière étape : confirmez-la ici {{confirm_url}} ou envoyez-nous « CONFIRMER {{code}} » sur WhatsApp. Sans confirmation sous 24 h, elle sera annulée.',
  },
  'order.confirmation_request': {
    subject: "Namp'lee — Confirmez votre commande {{order_number}}",
    body: "Bonjour {{buyer_first_name}}, c'est Namp'lee. Pouvez-vous confirmer votre commande {{order_number}} ({{total}}) ? Répondez simplement « Waaw ».",
  },
  'order.recipient_call_script': {
    subject: 'Appel destinataire',
    body: "Bonjour {{recipient_first_name}}, ici Namp'lee. Un proche vous a fait une commande. Quand et où pouvons-nous vous livrer ?",
  },
  'order.confirmed': {
    subject: "Namp'lee — Commande {{order_number}} confirmée",
    body: 'Votre commande {{order_number}} est confirmée. Nous la préparons ndank ndank, avec soin.',
  },
  'order.out_for_delivery': {
    subject: "Namp'lee — Commande {{order_number}} en route",
    body: 'Votre commande {{order_number}} est en route avec {{courier_first_name}} ({{courier_phone}}).',
  },
  'order.delivered': {
    subject: "Namp'lee — Commande {{order_number}} livrée",
    body: 'Livré ! Jërëjëf pour votre confiance. Ba beneen yoon !',
  },
  'order.cancelled': {
    subject: "Namp'lee — Commande {{order_number}} annulée",
    body: 'Votre commande {{order_number}} a été annulée. Une question ? Écrivez-nous sur WhatsApp : {{shop_whatsapp}}.',
  },
  back_in_stock: {
    subject: "Namp'lee — {{product_name}} est de retour",
    body: 'Bonne nouvelle : {{product_name}} est de retour ! Commandez-le ici : {{product_url}}',
  },
}

/**
 * Modèles critiques validés en wolof urbain dakarois (Phase 4 — §17).
 */
export const DEFAULT_TEMPLATES_WO: Readonly<
  Record<string, { readonly subject: string; readonly body: string }>
> = {
  'order.received': {
    subject: "Namp'lee — Wóoral sa komànd {{order_number}}",
    body: 'Jërëjëf {{buyer_first_name}} ! Jot nañu sa komànd {{order_number}} ({{total}}). Wóoral ko fii {{confirm_url}} walla yonnee « CONFIRMER {{code}} » ci WhatsApp ci biir 24 h.',
  },
  'order.confirmed': {
    subject: "Namp'lee — Komànd {{order_number}} wóor na",
    body: 'Sa komànd {{order_number}} wóor na. Nu ngi koy waajal ndank ndank ak teranga.',
  },
  'order.out_for_delivery': {
    subject: "Namp'lee — Komànd {{order_number}} ngi ci yoon",
    body: 'Sa komànd {{order_number}} ngi ci yoon ak {{courier_first_name}} ({{courier_phone}}).',
  },
  'order.delivered': {
    subject: "Namp'lee — Komànd {{order_number}} agsi na",
    body: 'Agsi na ! Jërëjëf bu baax. Ba beneen yoon !',
  },
  'order.cancelled': {
    subject: "Namp'lee — Komànd {{order_number}} ñu bayyi nañu ko",
    body: 'Sa komànd {{order_number}} ñu bayyi nañu ko. Soo amee laaj, bind ñu ci WhatsApp : {{shop_whatsapp}}.',
  },
  back_in_stock: {
    subject: "Namp'lee — {{product_name}} dellusi na",
    body: 'Xibaar bu neex : {{product_name}} dellusi na ci butik bi ! Komànde ko fii : {{product_url}}',
  },
}

export function getDefaultTemplate(
  templateKey: string,
  locale: Locale,
): { readonly subject: string; readonly body: string } | undefined {
  if (locale === 'wo' && DEFAULT_TEMPLATES_WO[templateKey]) {
    return DEFAULT_TEMPLATES_WO[templateKey]
  }
  return DEFAULT_TEMPLATES_FR[templateKey]
}

export function renderMessageTemplate(
  template: string,
  variables: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return variables[key] ?? ''
  })
}

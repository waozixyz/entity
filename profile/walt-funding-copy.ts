const languages = [
  "en",
  "cs",
  "de",
  "es",
  "fr",
  "id",
  "it",
  "ja",
  "ko",
  "pt",
  "ru",
  "zh"
];
const keys = [
  "review",
  "fees",
  "open",
  "waiting",
  "checking",
  "receipt",
  "order",
  "expired",
  "cancelled",
  "saved",
  "changed",
  "done"
];
const linking = [
  "Link your Telegram account to continue.",
  "Pro pokračování propojte svůj účet Telegramu.",
  "Verknüpfe dein Telegram-Konto, um fortzufahren.",
  "Vincula tu cuenta de Telegram para continuar.",
  "Associez votre compte Telegram pour continuer.",
  "Tautkan akun Telegram Anda untuk melanjutkan.",
  "Collega il tuo account Telegram per continuare.",
  "続行するにはTelegramアカウントを連携してください。",
  "계속하려면 Telegram 계정을 연결하세요.",
  "Associe a sua conta do Telegram para continuar.",
  "Привяжите аккаунт Telegram, чтобы продолжить.",
  "请关联您的 Telegram 账户以继续。"
];
// Kept with the optional connector so excluded editions contain no promotion.
const catalogs = [
  [
    "Review payment",
    "Walt shows any fees before you confirm.",
    "Continue in Telegram",
    "Waiting for payment.",
    "Checking your payment…",
    "Receipt",
    "Order",
    "This order expired.",
    "This order was cancelled.",
    "Could not save this payment. Reopen the page to recover it.",
    "The price changed. Review a new quote.",
    "Done"
  ],
  [
    "Zkontrolovat platbu",
    "Walt zobrazí případné poplatky před potvrzením.",
    "Pokračovat v Telegramu",
    "Čeká se na platbu.",
    "Kontrolujeme platbu…",
    "Potvrzení",
    "Objednávka",
    "Platnost objednávky vypršela.",
    "Objednávka byla zrušena.",
    "Platbu se nepodařilo uložit. Obnovte ji opětovným otevřením stránky.",
    "Cena se změnila. Zkontrolujte novou nabídku.",
    "Hotovo"
  ],
  [
    "Zahlung prüfen",
    "Walt zeigt dir mögliche Gebühren vor der Bestätigung.",
    "Weiter in Telegram",
    "Warte auf die Zahlung.",
    "Deine Zahlung wird geprüft…",
    "Beleg",
    "Bestellung",
    "Diese Bestellung ist abgelaufen.",
    "Diese Bestellung wurde abgebrochen.",
    "Die Zahlung konnte nicht gespeichert werden. Öffne die Seite erneut, um sie wiederherzustellen.",
    "Der Preis hat sich geändert. Prüfe ein neues Angebot.",
    "Fertig"
  ],
  [
    "Revisar pago",
    "Walt muestra las comisiones antes de confirmar.",
    "Continuar en Telegram",
    "Esperando el pago.",
    "Comprobando tu pago…",
    "Recibo",
    "Pedido",
    "Este pedido ha caducado.",
    "Este pedido se ha cancelado.",
    "No se pudo guardar el pago. Vuelve a abrir la página para recuperarlo.",
    "El precio ha cambiado. Revisa una nueva oferta.",
    "Listo"
  ],
  [
    "Vérifier le paiement",
    "Walt affiche les frais éventuels avant confirmation.",
    "Continuer dans Telegram",
    "En attente du paiement.",
    "Vérification de votre paiement…",
    "Reçu",
    "Commande",
    "Cette commande a expiré.",
    "Cette commande a été annulée.",
    "Impossible d’enregistrer le paiement. Rouvrez la page pour le récupérer.",
    "Le prix a changé. Vérifiez une nouvelle offre.",
    "Terminé"
  ],
  [
    "Tinjau pembayaran",
    "Walt menampilkan biaya sebelum Anda mengonfirmasi.",
    "Lanjutkan di Telegram",
    "Menunggu pembayaran.",
    "Memeriksa pembayaran Anda…",
    "Bukti pembayaran",
    "Pesanan",
    "Pesanan ini kedaluwarsa.",
    "Pesanan ini dibatalkan.",
    "Pembayaran tidak dapat disimpan. Buka kembali halaman untuk memulihkannya.",
    "Harga berubah. Tinjau penawaran baru.",
    "Selesai"
  ],
  [
    "Controlla il pagamento",
    "Walt mostra le eventuali commissioni prima della conferma.",
    "Continua su Telegram",
    "In attesa del pagamento.",
    "Verifica del pagamento…",
    "Ricevuta",
    "Ordine",
    "Questo ordine è scaduto.",
    "Questo ordine è stato annullato.",
    "Impossibile salvare il pagamento. Riapri la pagina per recuperarlo.",
    "Il prezzo è cambiato. Controlla una nuova offerta.",
    "Fine"
  ],
  [
    "支払いを確認",
    "手数料がある場合は、確定前にWaltに表示されます。",
    "Telegramで続ける",
    "支払いを待っています。",
    "支払いを確認しています…",
    "領収書",
    "注文",
    "この注文は有効期限が切れています。",
    "この注文はキャンセルされました。",
    "支払いを保存できませんでした。ページを開き直して復元してください。",
    "価格が変更されました。新しい見積もりをご確認ください。",
    "完了"
  ],
  [
    "결제 검토",
    "Walt에서 확인 전에 수수료를 표시합니다.",
    "Telegram에서 계속",
    "결제를 기다리는 중입니다.",
    "결제를 확인하는 중…",
    "영수증",
    "주문",
    "주문이 만료되었습니다.",
    "주문이 취소되었습니다.",
    "결제를 저장할 수 없습니다. 페이지를 다시 열어 복구하세요.",
    "가격이 변경되었습니다. 새 견적을 확인하세요.",
    "완료"
  ],
  [
    "Rever pagamento",
    "O Walt mostra as taxas antes da confirmação.",
    "Continuar no Telegram",
    "A aguardar pagamento.",
    "A verificar o pagamento…",
    "Recibo",
    "Pedido",
    "Este pedido expirou.",
    "Este pedido foi cancelado.",
    "Não foi possível guardar o pagamento. Reabra a página para o recuperar.",
    "O preço mudou. Reveja uma nova oferta.",
    "Concluído"
  ],
  [
    "Проверить платёж",
    "Walt покажет комиссии до подтверждения.",
    "Продолжить в Telegram",
    "Ожидание оплаты.",
    "Проверяем ваш платёж…",
    "Квитанция",
    "Заказ",
    "Срок действия заказа истёк.",
    "Заказ отменён.",
    "Не удалось сохранить платёж. Откройте страницу заново для восстановления.",
    "Цена изменилась. Проверьте новое предложение.",
    "Готово"
  ],
  [
    "核对付款",
    "Walt 会在确认前显示相关费用。",
    "在 Telegram 中继续",
    "正在等待付款。",
    "正在核实付款…",
    "收据",
    "订单",
    "此订单已过期。",
    "此订单已取消。",
    "无法保存付款信息。请重新打开页面恢复。",
    "价格已变更。请核对新的报价。",
    "完成"
  ]
];

export function walletText(language: string, key: string): string {
  const locale = languages.indexOf(language);
  if (key === "link") {
    return locale < 0 ? "" : linking[locale];
  }
  const item = keys.indexOf(key);
  return locale < 0 || item < 0 ? "" : catalogs[locale][item];
}

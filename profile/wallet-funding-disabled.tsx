import type { Element } from "ziran";

export function WalletFunding(props: {
  active: () => boolean;
  edition: string;
  enabled: boolean;
  app: string;
  language: () => string;
  locale: () => number;
  onCredited: () => void;
}): Element {
  return <div />;
}

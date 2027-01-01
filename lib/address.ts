export interface Address {
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  /** Só os 8 dígitos. */
  postalCode: string;
}

export const STATES =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

export function formatPostalCode(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

/** Endereço pode ficar incompleto no cadastro; só não pode ficar errado. */
export function parseAddress(read: (field: keyof Address) => unknown): { data: Address } | { error: string } {
  const text = (field: keyof Address) => String(read(field) ?? "").trim();
  const data: Address = {
    street: text("street"),
    number: text("number"),
    complement: text("complement"),
    district: text("district"),
    city: text("city"),
    state: text("state").toUpperCase(),
    postalCode: text("postalCode").replace(/\D/g, ""),
  };
  if (data.postalCode && data.postalCode.length !== 8) return { error: "CEP precisa ter 8 números." };
  if (data.state && !STATES.includes(data.state)) return { error: "UF inválida." };
  return { data };
}

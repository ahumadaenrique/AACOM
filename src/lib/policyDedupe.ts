export function normalizePolicyNumberKey(raw?: string | null): string {
  let s = String(raw || "").trim().toUpperCase();
  if (!s) return "";

  const prefixRegex = /^(?:P[OÓ]LIZA|POL|NO\.?|NUM(?:ERO)?\.?)[\s:\-#]*/i;
  for (let i = 0; i < 2; i++) {
    s = s.replace(prefixRegex, "").trim();
  }

  s = s.replace(/[^A-Z0-9]/g, "");
  if (!s) return "";

  const stripped = s.replace(/^0+(?=[A-Z0-9])/, "");
  return stripped || "0";
}

export function normalizePersonNameKey(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeEmailKey(raw?: string | null): string {
  return String(raw || "").trim().toLowerCase();
}

function normalizeCompanyKey(raw?: string | null): string {
  const s = normalizePersonNameKey(raw)
    .replace(/\b(seguros|de mexico|mexico|s a|sa|cv|de|la|el|grupo)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function companiesCompatible(a?: string | null, b?: string | null): boolean {
  const ka = normalizeCompanyKey(a);
  const kb = normalizeCompanyKey(b);
  if (!ka || !kb) return true;
  return ka === kb || ka.includes(kb) || kb.includes(ka);
}

export interface PolicyLookupRecord {
  id: string;
  policyNumber: string;
  insuranceCompany?: string | null;
  contractor?: string | null;
  userId: string;
  ownerName?: string | null;
  pdfUrl?: string | null;
  annualPremium?: number | null;
  isArchived: boolean;
}

export function findMatchingPolicyInList(
  existingPolicies: PolicyLookupRecord[],
  candidatePolicyNumber: string,
  candidateCompany?: string | null,
  excludePolicyId?: string
): { match: PolicyLookupRecord; matchType: "EXACT" | "NORMALIZED" } | null {
  const trimmedCandidate = String(candidatePolicyNumber || "").trim();
  if (!trimmedCandidate) return null;

  const lowerCandidate = trimmedCandidate.toLowerCase();
  const normCandidate = normalizePolicyNumberKey(trimmedCandidate);

  const candidates = existingPolicies.filter((p) => p.id !== excludePolicyId);
  // Prefer active policies over archived ones when both somehow exist
  const sorted = [
    ...candidates.filter((p) => !p.isArchived),
    ...candidates.filter((p) => p.isArchived),
  ];

  // 1. Exact case-insensitive match always wins
  const exactMatch = sorted.find(
    (p) => String(p.policyNumber || "").trim().toLowerCase() === lowerCandidate
  );
  if (exactMatch) {
    return { match: exactMatch, matchType: "EXACT" };
  }

  // 2. Normalized match (handles leading zeros, hyphens, spaces, "POL-" prefix)
  if (normCandidate.length >= 4) {
    const normMatch = sorted.find(
      (p) =>
        normalizePolicyNumberKey(p.policyNumber) === normCandidate &&
        companiesCompatible(p.insuranceCompany, candidateCompany)
    );
    if (normMatch) {
      return { match: normMatch, matchType: "NORMALIZED" };
    }
  }

  return null;
}

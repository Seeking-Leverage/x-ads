export type Severity = "error" | "warning";

export type Finding = {
  severity: Severity;
  code: string;
  message: string;
  path?: string;
};

export function error(code: string, message: string, path?: string): Finding {
  return { severity: "error", code, message, path };
}

export function warning(code: string, message: string, path?: string): Finding {
  return { severity: "warning", code, message, path };
}

export function hasErrors(findings: Finding[]): boolean {
  return findings.some((finding) => finding.severity === "error");
}

export function formatFindings(findings: Finding[]): string {
  if (findings.length === 0) return "OK: 0 errors, 0 warnings";
  const lines = findings.map((finding) => {
    const loc = finding.path ? ` (${finding.path})` : "";
    return `${finding.severity.toUpperCase()} ${finding.code}: ${finding.message}${loc}`;
  });
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  lines.push(`${errors} error(s), ${warnings} warning(s)`);
  return lines.join("\n");
}

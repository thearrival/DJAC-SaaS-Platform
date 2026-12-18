import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/contexts/useLocale";
import { usePageTitle } from "@/hooks/usePageTitle";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryErrorPanel } from "@/components/ui/query-error-panel";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  LoaderCircle,
  Sparkles,
  Building2,
  Globe2,
  ClipboardList,
  ShieldCheck,
  FileText,
  PartyPopper,
  Rocket,
} from "lucide-react";

export default function OnboardingWizard() {
  usePageTitle("Onboarding");
  const { t } = useLocale();
  const [, navigate] = useLocation();
  const _utils = trpc.useUtils();

  const updateProgressMutation = trpc.onboarding.updateProgress.useMutation();
  const completeOnboardingMutation = trpc.onboarding.complete.useMutation();

  const [activeStep, setActiveStep] = useState(0);
  const [selectedJurisdiction, setSelectedJurisdiction] = useState<
    | "China"
    | "Saudi Arabia"
    | "EU"
    | "US"
    | "Brazil"
    | "Both"
    | "Other"
    | "Global"
    | "United Kingdom"
    | "Canada"
    | "Australia"
    | "Japan"
    | "South Korea"
    | "Singapore"
    | "India"
    | "South Africa"
    | "Mexico"
    | "United Arab Emirates"
    | "Qatar"
    | "Kuwait"
    | "Bahrain"
    | "Oman"
    | "Jordan"
    | "Egypt"
  >("Both");
  const [selectedFrameworks, setSelectedFrameworks] = useState<string[]>([]);
  const [selectedObjectives, setSelectedObjectives] = useState<string[]>([]);
  const [selectedVendorId, setSelectedVendorId] = useState<number | null>(null);
  const [assessmentResult, setAssessmentResult] = useState<{
    riskLevel?: string;
    overallScore?: number;
    gaps?: unknown[];
  } | null>(null);
  const [reportResult, setReportResult] = useState<{
    fileName: string;
    format: "json" | "csv";
    content: string;
  } | null>(null);

  const [orgForm, setOrgForm] = useState({
    name: "",
    billingEmail: "",
    industry: "",
  });
  const [orgErrors, setOrgErrors] = useState<{
    name?: string;
    billingEmail?: string;
  }>({});

  const subStatusQuery = trpc.billing.getSubscriptionStatus.useQuery(
    undefined,
    {
      retry: false,
      refetchOnWindowFocus: false,
    }
  );
  const vendorsQuery = trpc.vendor.list.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const deadlinesQuery = trpc.deadlines.list.useQuery(
    {
      jurisdiction:
        selectedJurisdiction === "Other" ? "Both" : selectedJurisdiction,
    },
    { enabled: true, refetchOnWindowFocus: false }
  );

  const createOrgMutation = trpc.billing.createOrganization.useMutation({
    onSuccess: async () => {
      await subStatusQuery.refetch();
      setActiveStep(1);
    },
    onError: err => {
      toast.error(
        t("wizard.orgCreateError", "Failed to create organization.") +
          " " +
          err.message
      );
    },
  });

  const assessMutation = trpc.vendor.assess.useMutation({
    onSuccess: result => {
      setAssessmentResult(result);
      setActiveStep(6);
    },
    onError: err => {
      toast.error(
        t("wizard.assessError", "Assessment failed.") + " " + err.message
      );
    },
  });

  const reportMutation = trpc.vendor.report.useMutation({
    onSuccess: result => {
      setReportResult({
        fileName: result.fileName,
        format: result.format,
        content:
          typeof result.content === "string"
            ? result.content
            : JSON.stringify(result.content, null, 2),
      });
    },
    onError: err => {
      toast.error(
        t("wizard.reportError", "Failed to generate report.") +
          " " +
          err.message
      );
    },
  });

  const hasOrganization = Boolean(subStatusQuery.data?.organizationId);
  const organizationName = subStatusQuery.data?.organizationName ?? null;
  const vendors = vendorsQuery.data ?? [];
  const hasCoreLoadError =
    subStatusQuery.isError || vendorsQuery.isError || deadlinesQuery.isError;
  const coreLoadErrorMessage =
    subStatusQuery.error?.message ??
    vendorsQuery.error?.message ??
    deadlinesQuery.error?.message;

  const selectedVendor = useMemo(
    () => vendors.find(v => v.id === selectedVendorId) ?? null,
    [vendors, selectedVendorId]
  );

  const stepTitles = useMemo(
    () =>
      [
        t("wizard.step1", "🏢 Organization Setup"),
        t("wizard.step2", "🌍 Jurisdiction Focus"),
        t("wizard.stepFrameworks", "📋 Framework Selection"),
        t("wizard.stepObjectives", "🎯 Business Objectives"),
        t("wizard.step3", "🔍 Vendor Selection"),
        t("wizard.step4", "🤖 Run Assessment"),
        t("wizard.step5", "📄 Generate Report"),
      ] as const,
    [t]
  );

  const stepDone = {
    0: hasOrganization,
    1: Boolean(selectedJurisdiction),
    2: selectedFrameworks.length > 0,
    3: selectedObjectives.length > 0,
    4: Boolean(selectedVendorId),
    5: Boolean(assessmentResult),
    6: Boolean(reportResult),
  } as const;

  useEffect(() => {
    const firstIncomplete = [0, 1, 2, 3, 4, 5, 6].find(
      i => !stepDone[i as 0 | 1 | 2 | 3 | 4 | 5 | 6]
    );
    if (typeof firstIncomplete === "number") {
      setActiveStep(firstIncomplete);
    }
  }, [
    hasOrganization,
    selectedJurisdiction,
    selectedVendorId,
    assessmentResult,
    reportResult,
  ]);

  // Persist progress to server when a step becomes "done"
  useEffect(() => {
    const steps = [0, 1, 2, 3, 4, 5, 6];
    let currentStep: number | undefined;
    for (let i = steps.length - 1; i >= 0; i--) {
      if (stepDone[steps[i] as 0 | 1 | 2 | 3 | 4 | 5 | 6]) {
        currentStep = steps[i];
        break;
      }
    }
    if (currentStep === undefined || currentStep < 1) return;
    const responses: Record<string, unknown> = {};
    if (selectedJurisdiction) responses.jurisdiction = selectedJurisdiction;
    if (selectedFrameworks.length > 0)
      responses.frameworks = selectedFrameworks;
    if (selectedObjectives.length > 0)
      responses.objectives = selectedObjectives;
    if (!updateProgressMutation.isPending && !updateProgressMutation.data) {
      updateProgressMutation.mutate({
        step: currentStep,
        responses:
          Object.keys(responses).length > 0
            ? (responses as Record<string, unknown>)
            : undefined,
      });
    }
  }, [
    hasOrganization,
    selectedJurisdiction,
    selectedFrameworks,
    selectedObjectives,
  ]);

  // Mark onboarding complete when report is generated
  useEffect(() => {
    if (
      reportResult &&
      !completeOnboardingMutation.isPending &&
      !completeOnboardingMutation.data
    ) {
      completeOnboardingMutation.mutate();
    }
  }, [reportResult]);

  const handleCreateOrganization = () => {
    const next: { name?: string; billingEmail?: string } = {};
    if (!orgForm.name.trim())
      next.name = t("wizard.orgNameRequired", "Organization name is required");
    if (!orgForm.billingEmail.trim())
      next.billingEmail = t(
        "wizard.billingEmailRequired",
        "Billing email is required"
      );
    if (Object.keys(next).length) {
      setOrgErrors(next);
      return;
    }
    setOrgErrors({});
    createOrgMutation.mutate({
      name: orgForm.name.trim(),
      billingEmail: orgForm.billingEmail.trim(),
      industry: orgForm.industry.trim() || undefined,
      primaryJurisdiction: selectedJurisdiction,
    });
  };

  const handleRunAssessment = () => {
    if (!selectedVendorId) return;
    assessMutation.mutate({ vendorId: selectedVendorId });
  };

  const handleGenerateReport = () => {
    if (!selectedVendorId) return;
    reportMutation.mutate({ vendorId: selectedVendorId, format: "json" });
  };

  const downloadReport = () => {
    if (!reportResult) return;
    const blob = new Blob([reportResult.content], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = reportResult.fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="djac-page">
      <Card className="border-primary/30 bg-gradient-to-r from-blue-50/50 via-background to-cyan-50/50 dark:from-blue-950/20 dark:to-cyan-950/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {t("wizard.title", "Enterprise Onboarding Wizard")}
          </CardTitle>
          <CardDescription>
            {t(
              "wizard.subtitle",
              "Welcome aboard! 🚀 In 5 minutes, you'll set up your organization, pick your compliance jurisdictions, assess a vendor, and generate your first AI-powered compliance report. Let's get started!"
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Visual progress bar */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1.5">
              <span
                className="text-xs font-medium text-muted-foreground"
                role="status"
                aria-live="polite"
              >
                {t("wizard.progress", "Step {current} of {total}")
                  .replace("{current}", String(activeStep + 1))
                  .replace("{total}", String(stepTitles.length))}
              </span>
              <span className="text-xs font-semibold text-primary">
                {Math.round(((activeStep + 1) / stepTitles.length) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-cyan-400 transition-all duration-500"
                style={{
                  width: `${((activeStep + 1) / stepTitles.length) * 100}%`,
                }}
              />
            </div>
          </div>

          <div
            className="grid grid-cols-1 gap-2 md:grid-cols-7"
            aria-label={t("wizard.stepListLabel", "Onboarding steps")}
          >
            {stepTitles.map((title, index) => {
              const done = stepDone[index as 0 | 1 | 2 | 3 | 4];
              const active = activeStep === index;
              const statusText = done
                ? t("wizard.stepStatusDone", "Completed")
                : active
                  ? t("wizard.stepStatusCurrent", "Current step")
                  : t("wizard.stepStatusPending", "Pending");
              return (
                <button
                  key={title}
                  type="button"
                  onClick={() => setActiveStep(index)}
                  aria-current={active ? "step" : undefined}
                  aria-label={t(
                    "wizard.stepButtonLabel",
                    "Step {current} of {total}: {title}. {status}"
                  )
                    .replace("{current}", String(index + 1))
                    .replace("{total}", String(stepTitles.length))
                    .replace("{title}", title)
                    .replace("{status}", statusText)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition ${
                    active
                      ? "border-primary bg-primary/10 shadow-sm"
                      : done
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-border bg-card hover:bg-muted/50"
                  }`}
                >
                  {/* Numbered step indicator */}
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      done
                        ? "bg-emerald-500 text-white"
                        : active
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {done ? "✓" : index + 1}
                  </span>
                  <span className="line-clamp-1">{title}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {hasCoreLoadError && (
        <QueryErrorPanel
          message={
            coreLoadErrorMessage ??
            t("wizard.loadError", "Failed to load onboarding data.")
          }
          onRetry={() => {
            void subStatusQuery.refetch();
            void vendorsQuery.refetch();
            void deadlinesQuery.refetch();
          }}
          retryLabel={t("common.retry", "Retry")}
        />
      )}

      {activeStep === 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4" />
              1. {t("wizard.step1", "Organization Setup")}
            </CardTitle>
            <CardDescription>
              {hasOrganization
                ? t("wizard.step1_done", "Organization is already configured.")
                : t(
                    "wizard.step1_desc",
                    "Create your organization and start trial setup."
                  )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {hasOrganization ? (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
                {t("wizard.orgReady", "Organization connected")}:{" "}
                <strong>{organizationName}</strong>
              </div>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "wizard.requiredHint",
                    "Fields marked with * are required."
                  )}
                </p>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label>{t("wizard.orgName", "Organization name")} *</Label>
                    <Input
                      value={orgForm.name}
                      onChange={e => {
                        setOrgForm(prev => ({ ...prev, name: e.target.value }));
                        if (orgErrors.name)
                          setOrgErrors(p => ({ ...p, name: undefined }));
                      }}
                      placeholder={t(
                        "wizard.orgNamePlaceholder",
                        "Acme Compliance"
                      )}
                    />
                    {orgErrors.name && (
                      <p className="text-sm text-red-400">{orgErrors.name}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label>{t("wizard.billingEmail", "Billing email")} *</Label>
                    <Input
                      type="email"
                      value={orgForm.billingEmail}
                      onChange={e => {
                        setOrgForm(prev => ({
                          ...prev,
                          billingEmail: e.target.value,
                        }));
                        if (orgErrors.billingEmail)
                          setOrgErrors(p => ({
                            ...p,
                            billingEmail: undefined,
                          }));
                      }}
                      placeholder={t(
                        "wizard.billingEmailPlaceholder",
                        "finance@company.com"
                      )}
                    />
                    {orgErrors.billingEmail && (
                      <p className="text-sm text-red-400">
                        {orgErrors.billingEmail}
                      </p>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>{t("wizard.industry", "Industry (optional)")}</Label>
                  <Input
                    value={orgForm.industry}
                    onChange={e =>
                      setOrgForm(prev => ({
                        ...prev,
                        industry: e.target.value,
                      }))
                    }
                    placeholder={t("wizard.industryPlaceholder", "Technology")}
                  />
                </div>
                <Button
                  onClick={handleCreateOrganization}
                  disabled={createOrgMutation.isPending}
                >
                  {createOrgMutation.isPending && (
                    <LoaderCircle className="me-2 h-4 w-4 animate-spin" />
                  )}
                  {t("wizard.createOrg", "Create Organization")}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {activeStep === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe2 className="h-4 w-4" />
              2. {t("wizard.step2", "Jurisdiction Focus")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.step2_desc",
                "Pick your primary compliance jurisdiction to prioritize deadlines."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-w-sm space-y-1">
              <Label>{t("wizard.jurisdiction", "Jurisdiction")}</Label>
              <Select
                value={selectedJurisdiction}
                onValueChange={v => {
                  const valid = [
                    "China",
                    "Saudi Arabia",
                    "EU",
                    "US",
                    "Brazil",
                    "Global",
                    "Both",
                    "Other",
                    "United Kingdom",
                    "Canada",
                    "Australia",
                    "Japan",
                    "South Korea",
                    "Singapore",
                    "India",
                    "South Africa",
                    "Mexico",
                    "United Arab Emirates",
                    "Qatar",
                    "Kuwait",
                    "Bahrain",
                    "Oman",
                    "Jordan",
                    "Egypt",
                  ] as const;
                  if ((valid as readonly string[]).includes(v)) {
                    setSelectedJurisdiction(v as (typeof valid)[number]);
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={t(
                      "wizard.selectJurisdictionPlaceholder",
                      "Select a jurisdiction"
                    )}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Global">
                    {t("wizard.countryGlobal", "Global")}
                  </SelectItem>
                  <SelectItem value="Both">
                    {t("wizard.countryBoth", "Both")}
                  </SelectItem>
                  <SelectItem value="China">
                    {t("wizard.countryChina", "China")}
                  </SelectItem>
                  <SelectItem value="Saudi Arabia">
                    {t("wizard.countrySaudiArabia", "Saudi Arabia")}
                  </SelectItem>
                  <SelectItem value="EU">
                    {t("wizard.countryEU", "EU")}
                  </SelectItem>
                  <SelectItem value="US">
                    {t("wizard.countryUS", "US")}
                  </SelectItem>
                  <SelectItem value="Brazil">
                    {t("wizard.countryBrazil", "Brazil")}
                  </SelectItem>
                  <SelectItem value="United Kingdom">
                    {t("wizard.countryUK", "United Kingdom")}
                  </SelectItem>
                  <SelectItem value="Canada">
                    {t("wizard.countryCanada", "Canada")}
                  </SelectItem>
                  <SelectItem value="Australia">
                    {t("wizard.countryAustralia", "Australia")}
                  </SelectItem>
                  <SelectItem value="Japan">
                    {t("wizard.countryJapan", "Japan")}
                  </SelectItem>
                  <SelectItem value="South Korea">
                    {t("wizard.countrySouthKorea", "South Korea")}
                  </SelectItem>
                  <SelectItem value="Singapore">
                    {t("wizard.countrySingapore", "Singapore")}
                  </SelectItem>
                  <SelectItem value="India">
                    {t("wizard.countryIndia", "India")}
                  </SelectItem>
                  <SelectItem value="South Africa">
                    {t("wizard.countrySouthAfrica", "South Africa")}
                  </SelectItem>
                  <SelectItem value="Mexico">
                    {t("wizard.countryMexico", "Mexico")}
                  </SelectItem>
                  <SelectItem value="United Arab Emirates">
                    {t("wizard.countryUAE", "United Arab Emirates")}
                  </SelectItem>
                  <SelectItem value="Other">
                    {t("wizard.countryOther", "Other")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="rounded-lg border p-3">
              <p className="mb-2 text-sm font-medium">
                {t("wizard.deadlinePreview", "Deadline Preview")}
              </p>
              {deadlinesQuery.isLoading ? (
                <p
                  className="text-sm text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {t("wizard.loadingDeadlines", "Loading...")}
                </p>
              ) : deadlinesQuery.isError ? (
                <QueryErrorPanel
                  message={
                    deadlinesQuery.error?.message ??
                    t("wizard.deadlinesLoadError", "Failed to load deadlines.")
                  }
                  onRetry={() => {
                    void deadlinesQuery.refetch();
                  }}
                  retryLabel={t("common.retry", "Retry")}
                  className="border-destructive/30 p-3"
                  contentClassName="gap-2"
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(deadlinesQuery.data ?? []).slice(0, 6).map(item => (
                    <Badge key={item.id} variant="outline">
                      {item.frameworkCode}: {item.title.slice(0, 28)}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <Button onClick={() => setActiveStep(2)}>
              {t("wizard.continue", "Continue")}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* ── Step 2: Framework Selection ── */}
      {activeStep === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              {t("wizard.stepFrameworks", "Select Your Compliance Frameworks")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.frameworksDesc",
                "Choose the frameworks relevant to your organization. We'll personalize your dashboard and recommendations."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  "PDPL",
                  "NCA ECC",
                  "NCA CCC",
                  "PIPL",
                  "CSL",
                  "DSL",
                  "GDPR",
                  "CCPA",
                  "LGPD",
                  "ISO 27001",
                  "NIST CSF",
                  "SOC 2",
                  "HIPAA",
                  "PCI DSS",
                  "PIPEDA",
                  "APPI",
                  "PIPA (KR)",
                  "PDPA (SG)",
                  "POPIA",
                  "UK GDPR",
                  "Other",
                ] as const
              ).map(fw => {
                const selected = selectedFrameworks.includes(fw);
                return (
                  <button
                    key={fw}
                    type="button"
                    onClick={() =>
                      setSelectedFrameworks(prev =>
                        prev.includes(fw)
                          ? prev.filter(f => f !== fw)
                          : [...prev, fw]
                      )
                    }
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    {fw}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3">
              <Button onClick={() => setActiveStep(1)} variant="outline">
                {t("wizard.back", "Back")}
              </Button>
              <Button
                onClick={() => setActiveStep(3)}
                disabled={selectedFrameworks.length === 0}
              >
                {t("wizard.continue", "Continue")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveStep(3)}
              >
                {t("wizard.skip", "Skip for now")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 3: Business Objectives ── */}
      {activeStep === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              {t("wizard.stepObjectives", "What Are Your Goals?")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.objectivesDesc",
                "Select your primary objectives so we can tailor your experience."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  "Regulatory Compliance",
                  "Vendor Risk Management",
                  "Risk Assessment",
                  "Security Governance",
                  "Audit Readiness",
                  "Executive Reporting",
                  "AI-Powered Reports",
                  "Continuous Monitoring",
                  "Incident Management",
                  "Data Privacy",
                  "Cross-Border Compliance",
                  "Team Collaboration",
                ] as const
              ).map(obj => {
                const selected = selectedObjectives.includes(obj);
                return (
                  <button
                    key={obj}
                    type="button"
                    onClick={() =>
                      setSelectedObjectives(prev =>
                        prev.includes(obj)
                          ? prev.filter(o => o !== obj)
                          : [...prev, obj]
                      )
                    }
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    {selected ? "✓ " : ""}
                    {obj}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3">
              <Button onClick={() => setActiveStep(2)} variant="outline">
                {t("wizard.back", "Back")}
              </Button>
              <Button onClick={() => setActiveStep(4)}>
                {t("wizard.continue", "Continue")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveStep(6)}
              >
                {t("wizard.skip", "Skip for now")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 4: Vendor Selection ── */}

      {activeStep === 4 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              5. {t("wizard.step3", "Vendor Selection")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.step3_desc",
                "Choose an existing vendor profile or create one first."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {vendorsQuery.isLoading ? (
              <p
                className="text-sm text-muted-foreground"
                role="status"
                aria-live="polite"
              >
                {t("wizard.loadingVendors", "Loading vendors...")}
              </p>
            ) : vendorsQuery.isError ? (
              <QueryErrorPanel
                message={
                  vendorsQuery.error?.message ??
                  t("wizard.vendorsLoadError", "Failed to load vendors.")
                }
                onRetry={() => {
                  void vendorsQuery.refetch();
                }}
                retryLabel={t("common.retry", "Retry")}
                className="border-destructive/30 p-3"
              />
            ) : vendors.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {t("wizard.noVendors", "No vendor profiles found yet.")}
                </p>
                <Button
                  variant="outline"
                  onClick={() => navigate("/vendor-assessment")}
                >
                  {t(
                    "wizard.createVendor",
                    "Go to Vendor Assessment to create one"
                  )}
                </Button>
              </div>
            ) : (
              <>
                <div className="max-w-md space-y-1">
                  <Label>{t("wizard.selectVendor", "Select vendor")}</Label>
                  <Select
                    value={selectedVendorId ? String(selectedVendorId) : ""}
                    onValueChange={value => setSelectedVendorId(Number(value))}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={t(
                          "wizard.selectVendorPlaceholder",
                          "Choose a vendor"
                        )}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {vendors.map(vendor => (
                        <SelectItem key={vendor.id} value={String(vendor.id)}>
                          {vendor.vendorName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedVendor ? (
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                    {t("wizard.selectedVendor", "Selected")}:{" "}
                    <strong>{selectedVendor.vendorName}</strong>
                  </div>
                ) : null}

                <Button
                  onClick={() => setActiveStep(5)}
                  disabled={!selectedVendorId}
                >
                  {t("wizard.continueToAssessment", "Continue to Assessment")}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {activeStep === 5 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              6. {t("wizard.step4", "Run Assessment")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.step4_desc",
                "Run AI compliance assessment for selected vendor."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("wizard.vendor", "Vendor")}:{" "}
              <strong>{selectedVendor?.vendorName ?? "—"}</strong>
            </p>

            <Button
              onClick={handleRunAssessment}
              disabled={!selectedVendorId || assessMutation.isPending}
            >
              {assessMutation.isPending && (
                <LoaderCircle className="me-2 h-4 w-4 animate-spin" />
              )}
              {t("wizard.runAssessment", "Run Assessment")}
            </Button>

            {assessmentResult ? (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
                <p>
                  {t("wizard.assessmentDone", "Assessment complete")}:{" "}
                  <strong>
                    {String(
                      assessmentResult.riskLevel ??
                        t("wizard.unknown", "unknown")
                    )}
                  </strong>
                </p>
                <p>
                  {t("wizard.score", "Score")}:{" "}
                  <strong>{Number(assessmentResult.overallScore ?? 0)}%</strong>
                </p>
                <p>
                  {t("wizard.gaps", "Gaps")}:{" "}
                  <strong>{assessmentResult.gaps?.length ?? 0}</strong>
                </p>
              </div>
            ) : null}

            <Button
              variant="outline"
              onClick={() => setActiveStep(4)}
              disabled={!assessmentResult}
            >
              {t("wizard.continueToReport", "Continue to Report")}
            </Button>
          </CardContent>
        </Card>
      )}

      {activeStep === 6 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              7. {t("wizard.step5", "Generate Report")}
            </CardTitle>
            <CardDescription>
              {t(
                "wizard.step5_desc",
                "Export a first compliance report for stakeholders."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              onClick={handleGenerateReport}
              disabled={!selectedVendorId || reportMutation.isPending}
            >
              {reportMutation.isPending && (
                <LoaderCircle className="me-2 h-4 w-4 animate-spin" />
              )}
              {t("wizard.generateReport", "Generate JSON Report")}
            </Button>

            {reportResult ? (
              <div className="space-y-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3">
                <p className="text-sm">
                  {t("wizard.reportReady", "Report ready")}:{" "}
                  <strong>{reportResult.fileName}</strong>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={downloadReport}>
                    {t("wizard.download", "Download")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate("/report-center")}
                  >
                    {t("wizard.openReportCenter", "Open Report Center")}
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* ── Completion Celebration ────────────────────────────────────────── */}
      {reportResult && (
        <Card className="border-emerald-500/50 bg-gradient-to-br from-emerald-50/60 via-background to-blue-50/60 dark:from-emerald-950/30 dark:to-blue-950/30">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20">
              <PartyPopper className="h-8 w-8 text-emerald-600" />
            </div>
            <CardTitle className="text-2xl">
              {t("wizard.congratsTitle", "You're All Set!")}
            </CardTitle>
            <CardDescription className="text-base">
              {t(
                "wizard.congratsDesc",
                "Your organization is configured, your first compliance report has been generated, and you're ready to explore the full platform. DJAC is now watching your compliance posture."
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4">
            <div className="grid w-full max-w-md grid-cols-3 gap-4 text-center">
              <div className="rounded-lg bg-background p-3 border">
                <div className="text-lg font-bold text-primary">
                  {selectedFrameworks.length}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t("wizard.congratsFrameworks", "Frameworks")}
                </div>
              </div>
              <div className="rounded-lg bg-background p-3 border">
                <div className="text-lg font-bold text-primary">
                  {selectedVendorId ? 1 : 0}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t("wizard.congratsVendors", "Vendors")}
                </div>
              </div>
              <div className="rounded-lg bg-background p-3 border">
                <div className="text-lg font-bold text-primary">
                  {reportResult ? 1 : 0}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t("wizard.congratsReports", "Reports")}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 justify-center">
              <Button
                size="lg"
                onClick={() => navigate("/dashboard")}
                className="gap-2"
              >
                <Rocket className="h-4 w-4" />
                {t("wizard.goToDashboard", "Launch Dashboard")}
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => navigate("/report-center")}
              >
                {t("wizard.openReportCenter", "Open Report Center")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

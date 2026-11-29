// Petits composants dans l'esprit shadcn/ui (copiés localement, sans dépendance distante).
// Style « Graphite » : bordures fines, peu d'ombres, une seule couleur d'accent.
import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "outline" | "ghost" | "destructive" | "secondary" | "link";
const variants: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
  outline: "border border-input bg-card text-foreground hover:bg-muted",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
  destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  secondary: "bg-muted text-foreground hover:bg-muted/70",
  link: "h-auto px-0 text-primary underline-offset-4 hover:underline",
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" | "lg" }
>(({ className, variant = "default", size = "md", ...props }, ref) => (
  <button
    ref={ref}
    className={cn(
      "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium",
      "transition-colors duration-150 ease-out disabled:pointer-events-none disabled:opacity-50",
      size === "sm" ? "h-8 px-3 text-[13px]" : size === "lg" ? "h-11 px-5 text-[15px]" : "h-9 px-3.5 text-sm",
      variants[variant],
      className,
    )}
    {...props}
  />
));
Button.displayName = "Button";

const fieldBase =
  "w-full rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground/70 " +
  "outline-none transition-[border-color,box-shadow] duration-150 focus:border-primary focus:ring-[3px] focus:ring-primary/20 " +
  "disabled:cursor-not-allowed disabled:opacity-60";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} autoComplete="off" spellCheck={false} className={cn(fieldBase, "h-10 px-3", className)} {...props} />
  ),
);
Input.displayName = "Input";

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea spellCheck={false} {...props} className={cn(fieldBase, "p-3 font-mono", props.className)} />;
}
Textarea.displayName = "Textarea";

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(fieldBase, "h-10 px-3", props.className)} />;
}

export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <label className={cn("mb-1.5 block text-sm font-medium text-foreground", className)}>{children}</label>;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-lg border bg-card p-5 text-card-foreground", className)}>{children}</div>;
}

export function CardTitle({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[15px] font-semibold">{children}</h2>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** En-tête de page : titre, sous-titre et actions alignées à droite. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = "default" | "success" | "warning" | "destructive" | "muted";
const tones: Record<Tone, string> = {
  default: "bg-primary/10 text-primary border-primary/20",
  success: "bg-success/10 text-success border-success/20",
  warning: "bg-warning/10 text-warning border-warning/20",
  destructive: "bg-destructive/10 text-destructive border-destructive/20",
  muted: "bg-muted text-muted-foreground border-border",
};
const dots: Record<Tone, string> = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/60",
};

export function Badge({ tone = "default", dot, children }: { tone?: Tone; dot?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        tones[tone],
      )}
    >
      {dot && <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", dots[tone])} />}
      {children}
    </span>
  );
}

export function Dot({ tone = "default", className }: { tone?: Tone; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2 w-2 shrink-0 rounded-full", dots[tone], className)} />;
}

export function Alert({ tone = "default", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-md border px-3.5 py-2.5 text-sm leading-relaxed", tones[tone])} role="alert">
      {children}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px] animate-in fade-in-0"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-xl border bg-card p-6 shadow-lg animate-in fade-in-0 zoom-in-95"
        role="document"
      >
        <ModalHeader title={title} onClose={onClose} />
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({ title, onClose }: { title: string; onClose?: () => void }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h3 className="text-base font-semibold">{title}</h3>
      {onClose && (
        <button
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onClose}
          aria-label="Fermer"
        >
          ✕
        </button>
      )}
    </div>
  );
}

export function Spinner() {
  return (
    <span
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      role="status"
      aria-label="Loading"
    />
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

type ToastVariant = "default" | "success" | "warning" | "destructive";
const toastVariants: Record<ToastVariant, string> = {
  default: "border-border",
  success: "border-success/40",
  warning: "border-warning/40",
  destructive: "border-destructive/40",
};

type ToastAction = { label: string; onClick: () => void };
export function Toast({
  title,
  description,
  variant = "default",
  action,
  duration = 5000,
}: {
  title: string;
  description?: string;
  variant?: ToastVariant;
  action?: ToastAction;
  duration?: number;
}) {
  const [visible, setVisible] = React.useState(true);

  React.useEffect(() => {
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [duration]);

  if (!visible) return null;

  return (
    <div
      role="status"
      className={cn(
        "fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-lg border bg-card px-4 py-3 text-card-foreground shadow-lg",
        "animate-in fade-in-0 slide-in-from-bottom-2",
        toastVariants[variant],
      )}
    >
      {variant !== "default" && <Dot tone={variant} />}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        {description && <p className="truncate text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <button
          className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-muted"
          onClick={() => {
            action.onClick();
            setVisible(false);
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export function Tooltip({ children, title }: { children: React.ReactNode; title: string }) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      <div
        role="tooltip"
        className={cn(
          "pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap",
          "rounded-md border bg-card px-2 py-1 text-xs text-foreground shadow-md",
          "transition-opacity duration-150",
          visible ? "opacity-100" : "opacity-0",
        )}
      >
        {title}
      </div>
    </div>
  );
}

export function Skeleton({ className, animated = true }: { className?: string; animated?: boolean }) {
  return <span className={cn("block rounded-md bg-muted", animated && "animate-pulse", className)} />;
}

export function StatCard({
  value,
  label,
  subtitle,
  icon,
  sparkline,
  className,
}: {
  value: string | number;
  label: string;
  subtitle?: string;
  icon?: React.ReactNode;
  sparkline?: number[];
  className?: string;
}) {
  const points =
    sparkline && sparkline.length > 1
      ? sparkline.map((v, i) => `${(i / (sparkline.length - 1)) * 100},${48 - (Math.max(0, Math.min(100, v)) / 100) * 44}`).join(" ")
      : "";

  return (
    <Card className={cn("flex h-full flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[13px] text-muted-foreground">{label}</p>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </div>
      <p className="tabular text-[28px] font-semibold leading-none tracking-tightish">{value}</p>
      {points && (
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="h-10 w-full text-primary" fill="none" aria-hidden>
          <polyline points={points} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      )}
      {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  illustration,
  action,
  className,
}: {
  title: string;
  description?: string;
  illustration?: string;
  action?: { label: string; onClick: () => void };
  className?: string;
}) {
  return (
    <Card className={cn("py-12 text-center", className)}>
      {illustration && <img src={illustration} alt="" className="mx-auto mb-4 h-24 w-24 opacity-50" />}
      <h3 className="mb-1 text-base font-semibold">{title}</h3>
      {description && <p className="mx-auto mb-6 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && (
        <Button variant="outline" size="sm" className="mx-auto" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </Card>
  );
}

export function Drawer({
  open,
  anchor = "left",
  onClose,
  children,
}: {
  open: boolean;
  anchor?: "left" | "right";
  onClose?: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/60 animate-in fade-in-0" onClick={onClose} />
      <div
        className={cn(
          "relative flex h-full w-full max-w-xs flex-col border bg-sidebar p-4 shadow-lg",
          anchor === "left" ? "mr-auto animate-in slide-in-from-left" : "ml-auto animate-in slide-in-from-right",
        )}
      >
        {children}
      </div>
    </div>
  );
}

type Tab = { id: string; label: string; content: React.ReactNode };
export function Tabs({ tabs, defaultValue, onChange }: { tabs: Tab[]; defaultValue?: string; onChange?: (id: string) => void }) {
  const [active, setActive] = React.useState(defaultValue ?? tabs[0]?.id ?? "");
  return (
    <div>
      <div className="mb-4 flex gap-4 border-b" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active === tab.id}
            className={cn(
              "-mb-px border-b-2 px-1 pb-2.5 pt-1 text-sm font-medium transition-colors",
              active === tab.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => {
              setActive(tab.id);
              onChange?.(tab.id);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div>{tabs.find((t) => t.id === active)?.content}</div>
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150",
        checked ? "bg-primary" : "bg-input",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
      onClick={() => !disabled && onCheckedChange(!checked)}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ease-out",
          checked ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={cn("inline-flex items-center gap-0.5 rounded-md border bg-muted/60 p-0.5", disabled && "opacity-50")}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          className={cn(
            "rounded-[6px] px-3 py-1 text-sm font-medium transition-colors duration-150",
            disabled && "cursor-not-allowed",
            value === option.value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => !disabled && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CardDepth({
  depth = "md",
  className,
  children,
}: {
  depth?: "sm" | "md" | "lg";
  className?: string;
  children: React.ReactNode;
}) {
  const shadows = { sm: "shadow-sm", md: "shadow-md", lg: "shadow-lg" };
  return <div className={cn("rounded-lg border bg-card", shadows[depth], className)}>{children}</div>;
}

export function BorderFine({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("border border-border/60 transition-colors duration-150 hover:border-border", className)}>{children}</div>
  );
}

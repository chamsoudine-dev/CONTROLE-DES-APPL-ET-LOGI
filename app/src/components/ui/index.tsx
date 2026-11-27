// Petits composants dans l'esprit shadcn/ui (copiés localement, sans dépendance distante).
import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "outline" | "ghost" | "destructive" | "secondary" | "link";
const variants: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground hover:opacity-90",
  outline: "border bg-transparent hover:bg-muted",
  ghost: "hover:bg-muted",
  destructive: "bg-destructive text-destructive-foreground hover:opacity-90",
  secondary: "bg-muted text-foreground hover:opacity-80",
  link: "underline-offset-4 hover:underline text-primary",
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }
>(({ className, variant = "default", size = "md", ...props }, ref) => (
  <button
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center gap-2 rounded-md font-medium transition disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
      "duration-150 ease-out",
      size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
      variants[variant],
      className,
    )}
    {...props}
  />
));
Button.displayName = "Button";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      autoComplete="off"
      spellCheck={false}
      className={cn(
        "h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary transition-colors duration-150",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      spellCheck={false}
      {...props}
      className={cn(
        "w-full rounded-md border bg-background p-3 font-mono text-sm outline-none focus:ring-2 focus:ring-primary transition-colors duration-150",
        props.className,
      )}
    />
  );
}
Textarea.displayName = "Textarea";

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn("h-10 w-full rounded-md border bg-background px-3 text-sm appearance-none", props.className)}
    />
  );
}

export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <label className={cn("mb-1 block text-sm font-medium", className)}>{children}</label>;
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
  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-5 text-card-foreground shadow-sm",
        "transition-all duration-150 ease-out hover:shadow-md",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardTitle({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">{children}</h2>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

type Tone = "default" | "success" | "warning" | "destructive" | "muted";
const tones: Record<Tone, string> = {
  default: "bg-primary/10 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  destructive: "bg-destructive/15 text-destructive",
  muted: "bg-muted text-muted-foreground",
};
export function Badge({ tone = "default", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium transition-colors duration-150",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Alert({ tone = "default", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <div
      className={cn("rounded-md px-3 py-2 text-sm", tones[tone])}
      role="alert"
    >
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
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-lg border bg-card p-5 shadow-lg"
        role="document"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label="Fermer"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({
  title,
  onClose,
}: {
  title: string;
  onClose?: () => void;
}) {
  return (
    <div className="mb-4 flex items-center justify-between">
      <h3 className="text-lg font-semibold">{title}</h3>
      {onClose && (
        <button
          className="text-muted-foreground hover:text-foreground"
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
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

// NEW: Toast component
type ToastVariant = "default" | "success" | "warning" | "destructive";
const toastVariants: Record<ToastVariant, string> = {
  default: "bg-card text-card-foreground border",
  success: "bg-success/20 text-success border-success/30",
  warning: "bg-warning/20 text-warning border-warning/30",
  destructive: "bg-destructive/20 text-destructive border-destructive/30",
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
  const [isVisible, setVisible] = React.useState(true);
  const [hasAutoClosed, setAutoClosed] = React.useState(false);

  React.useEffect(() => {
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [duration]);

  if (!isVisible && hasAutoClosed) return null;

  return (
    <div
      className={cn(
        "fixed bottom-4 right-4 flex items-center gap-3 rounded-lg px-5 py-3 shadow-lg z-50",
        "transform transition-transform duration-300 ease-out",
        "border-t-4",
        toastVariants[variant],
      )}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{title}</p>
        {description && <p className="text-sm truncate opacity-90">{description}</p>}
      </div>
      {action && (
        <button
          className="ml-3 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150 hover:opacity-80"
          onClick={() => {
            action.onClick();
            setAutoClosed(true);
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

// NEW: Tooltip component
export function Tooltip({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      {children}
      <div
        role="tooltip"
        className={cn(
          "absolute left-1/2 -translate-x-1/2 bottom-full mb-2",
          "bg-muted text-muted-foreground text-xs rounded-md px-2 py-1 shadow-sm",
          "border border-muted/50",
          "opacity-0 transition-all duration-200 ease-out",
          visible && "opacity-100 translate-y-0",
          visible || "translate-y-1",
        )}
      >
        {title}
      </div>
    </div>
  );
}

// NEW: Skeleton component
export function Skeleton({
  className,
  animated = true,
}: {
  className?: string;
  animated?: boolean;
}) {
  const baseClasses = cn(
    "rounded-md bg-gradient-to-r from-transparent via-muted/30 to-transparent",
    "shimmer:shimmer-shadow",
    className,
  );

  if (!animated) return <span className={baseClasses} />;

  return (
    <span
      className={cn(
        "animate-shimmer",
        "bg-gradient-to-r from-transparent via-muted/30 to-transparent",
        "shimmer-shadow",
        baseClasses,
      )}
    />
  );
}

// NEW: StatCard with sparkline SVG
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
  const [width, setWidth] = React.useState(200);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (ref.current) {
      setWidth(ref.current.offsetWidth);
    }
  }, []);

  const sparklinePath = sparkline
    ? sparkline
        .map((v, i) => `${(i / (sparkline.length - 1)) * 100}% ${v}%`)
        .join(" L ")
    : "";

  return (
    <Card className={cn(className, "h-full flex flex-col justify-between")}>
      {icon && <div className="flex justify-center mb-3">{icon}</div>}
      <div className="flex-1">
        <p className="text-sm font-medium truncate">{label}</p>
        <p className="text-2xl font-bold">{typeof value === "number" ? value : value}</p>
      </div>
      {sparkline && sparkline.length > 0 && (
        <div ref={ref} className="mt-3 h-12 w-full">
          <svg
            viewBox={`0 0 ${width || 200} 48`}
            className="w-full h-full text-xs"
            fill="none"
          >
            <polyline
              points={sparklinePath}
              fill="none"
              stroke="hsl(var(--color-primary))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}
      {subtitle && <p className="text-xs text-muted-foreground truncate mt-2">{subtitle}</p>}
    </Card>
  );
}

// NEW: EmptyState with illustration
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
    <Card className={cn(className, "text-center py-12")}>
      {illustration && (
        <img
          src={illustration}
          alt=""
          className="mx-auto h-24 w-24 opacity-50 mb-4"
        />
      )}
      <h3 className="text-xl font-semibold mb-2">{title}</h3>
      {description && <p className="text-muted-foreground mb-6">{description}</p>}
      {action && (
        <Button
          variant="outline"
          size="sm"
          className="mx-auto"
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      )}
    </Card>
  );
}

// NEW: Drawer component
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
    <div
      className="fixed inset-0 z-40 flex"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative flex w-full max-w-xs items-center">
        <div
          className="fixed inset-0 bg-black/50 transition-opacity"
          onClick={onClose}
        />
        <div
          className={cn(
            "relative ml-auto flex h-full w-full flex-col rounded-l-lg border bg-card p-4 shadow-xl",
            "transition-transform duration-300 ease-out",
            anchor === "left" && "rounded-l-lg rounded-r-none",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

// NEW: Tabs component
type Tab = { id: string; label: string; content: React.ReactNode };
export function Tabs({ tabs, defaultValue, onChange }: {
  tabs: Tab[];
  defaultValue?: string;
  onChange?: (id: string) => void;
}) {
  const [active, setActive] = React.useState(defaultValue ?? tabs[0]?.id ?? "");
  return (
    <div>
      <div className="mb-4 flex border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={cn(
              "flex-1 px-4 py-2 text-sm font-medium transition-colors",
              "border-b-2",
              active === tab.id
                ? "border-primary text-primary"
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

// NEW: Switch component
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
        "relative inline-flex h-6 w-11 items-center rounded-full border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
        checked ? "border-primary bg-primary" : "border-muted bg-background",
        disabled && "opacity-50 cursor-not-allowed",
        className,
      )}
      onClick={() => !disabled && onCheckedChange(!checked)}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 transform rounded-full transition-transform duration-150 ease-out",
          checked ? "translate-x-5 bg-primary-foreground" : "translate-x-1 bg-background",
        )}
      />
    </button>
  );
}

// NEW: SegmentedControl component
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
  const [highlightPos, setHighlightPos] = React.useState({ left: 0, width: 0 });
  const containerRef = React.useRef<HTMLDivElement>(null);
  const buttonRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  React.useEffect(() => {
    const activeIndex = options.findIndex((o) => o.value === value);
    const activeButton = buttonRefs.current[activeIndex];
    if (activeButton && containerRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const buttonRect = activeButton.getBoundingClientRect();
      setHighlightPos({
        left: buttonRect.left - containerRect.left,
        width: buttonRect.width,
      });
    }
  }, [value, options]);

  return (
    <div
      ref={containerRef}
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-muted p-1",
        disabled && "opacity-50",
      )}
    >
      <div
        className="absolute top-0 bottom-0 rounded-md bg-primary text-primary-foreground transition-transform duration-150 ease-out"
        style={{ left: `${highlightPos.left}px`, width: `${highlightPos.width}px` }}
      />
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(el) => { buttonRefs.current[index] = el; }}
          type="button"
          disabled={disabled}
          className={cn(
            "relative z-10 w-full px-4 py-1.5 text-sm font-medium rounded-md",
            "transition-colors duration-150",
            disabled && "cursor-not-allowed",
            value === option.value ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => !disabled && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// NEW: Card with depth and border
export function CardDepth({
  depth = "md",
  className,
  children,
}: {
  depth?: "sm" | "md" | "lg";
  className?: string;
  children: React.ReactNode;
}) {
  const shadows = {
    sm: "shadow-sm",
    md: "shadow-md",
    lg: "shadow-lg",
  };
  return (
    <div
      className={cn(
        "rounded-lg border bg-card",
        shadows[depth],
        "transition-all duration-150 ease-out hover:shadow-lg",
        className,
      )}
    >
      {children}
    </div>
  );
}

// NEW: BorderFine component
export function BorderFine({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "border border-border/50",
        "hover:border-border transition-colors duration-150",
        className,
      )}
    >
      {children}
    </div>
  );
}
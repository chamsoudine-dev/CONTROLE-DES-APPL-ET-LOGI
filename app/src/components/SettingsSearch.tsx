// Composant de recherche pour les paramètres
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface SettingsSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function SettingsSearch({ value, onChange, placeholder = "Rechercher dans les paramètres..." }: SettingsSearchProps) {
  return (
    <div className="relative mb-6">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          "w-full pl-10 pr-10 h-10 rounded-md border bg-background px-3 text-sm outline-none",
          "focus:ring-2 focus:ring-primary focus:ring-offset-2 transition-colors duration-150",
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Effacer la recherche"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
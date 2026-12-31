"use client";

/** Escolha entre 2 a 4 opções, como campo de formulário. */
export function Segmented<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name?: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-[13px] font-medium text-muted">{legend}</legend>
      <div className="inline-flex rounded-[10px] bg-raised p-[3px] shadow-bevel-in">
        {options.map(([key, label]) => (
          <label key={key} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              value={key}
              checked={value === key}
              onChange={() => onChange(key)}
              className="peer sr-only"
            />
            <span className="flex h-7 items-center rounded-[7px] px-3 text-[13px] font-medium text-secondary-ink transition-colors peer-checked:bg-selected peer-checked:text-ink peer-checked:shadow-bevel-selected peer-focus-visible:ring-2 peer-focus-visible:ring-brand/50 pointer-coarse:h-10">
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

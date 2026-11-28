import React, { useId, useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';

interface FormFieldProps {
  label: string;
  hint?: string;
  errorText?: string;
  required?: boolean;
  children: (inputProps: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid': boolean;
    onBlur: () => void;
    onInput: () => void;
    onInvalid: () => void;
  }) => React.ReactNode;
}

export function FormField({
  label,
  hint,
  errorText = 'Please enter a valid value.',
  required = false,
  children,
}: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const [interactedInvalid, setInteractedInvalid] = useState(false);

  const describedBy = [hint ? hintId : null, interactedInvalid ? errorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="cm-field mb-4">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-800">
        {label}
        {required ? (
          <span className="ml-1 text-red-700" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {hint ? (
        <span id={hintId} className="mb-1.5 block text-xs text-slate-600">
          {hint}
        </span>
      ) : null}
      {children({
        id,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        'aria-invalid': interactedInvalid,
        onBlur: () => {
          const el = document.getElementById(id) as HTMLInputElement | null;
          if (el && (el.value !== '' || interactedInvalid)) {
            setInteractedInvalid(!el.validity.valid);
          }
        },
        onInput: () => {
          const el = document.getElementById(id) as HTMLInputElement | null;
          if (el && el.validity.valid) {
            setInteractedInvalid(false);
          }
        },
        onInvalid: () => {
          setInteractedInvalid(true);
        },
      })}
      <div id={errorId} className="cm-field-error">
        <AlertCircle className="h-4 w-4 shrink-0" role="img" aria-label="Error" />
        <span>{errorText}</span>
      </div>
    </div>
  );
}

interface PasswordInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
}

export function PasswordInput({ id, className = '', ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const warningId = `${id}-toggle-warn`;

  return (
    <div className="relative flex items-center">
      <input
        {...rest}
        id={id}
        type={visible ? 'text' : 'password'}
        className={`cm-input pr-12 ${className}`}
      />
      <span id={warningId} className="visually-hidden">
        Warning: toggling visibility displays your password on screen.
      </span>
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-describedby={warningId}
        className="absolute right-2 inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

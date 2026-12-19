// The maker's credit, shown on the public pages.
export const AUTHOR = { name: 'Jawwad Nagarmat', url: 'https://github.com/7awwad' };

export default function BuiltBy({ className = '' }: { className?: string }) {
  return (
    <a className={`built-by ${className}`} href={AUTHOR.url} target="_blank" rel="noopener noreferrer author">
      <span className="built-by-dot" aria-hidden="true" />Built by <b>{AUTHOR.name}</b>
    </a>
  );
}

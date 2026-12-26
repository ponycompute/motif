/** Markdown files imported with { type: "text" }, which Bun bundles as strings. */
declare module "*.md" {
  const content: string;
  export default content;
}

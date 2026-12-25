/**
 * @seaforms/react: Seaforms forms for React, Next.js and Astro.
 *
 *   import { Form } from "@seaforms/react";
 *   import contact from "./forms/contact.seaforms.json";
 *   <Form schema={contact} />
 *
 * The form ships in your HTML, takes your site's styles, works before JavaScript loads and
 * never shifts the page. Optional styles: `import "@seaforms/react/theme.css"`.
 */
export { DEFAULT_API, Form, prepareDefinition, SUPPORTED_FEATURES, unsupportedFeatures, type FormProps } from "./Form.tsx";
export { Parts, type ClassNames, type Part } from "./parts.ts";
export { FormPreview, type FormPreviewProps } from "./preview.tsx";

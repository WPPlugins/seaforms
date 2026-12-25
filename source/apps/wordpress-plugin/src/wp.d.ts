/**
 * The parts of WordPress's editor globals this plugin uses (loaded by WordPress, never bundled).
 * `wp.element` is WordPress's React, so React's own types describe it.
 */
import type { FC, Fragment as ReactFragment, JSX as ReactJSX, ReactElement, ReactNode, createElement, useEffect, useRef, useState } from "react";

type C<P = object> = FC<P & { children?: ReactNode }>;

export interface Block { clientId: string; name: string; attributes: Record<string, unknown>; innerBlocks: Block[] }

declare global {
  /** JSX drawn with `wp.element` (editor.tsx's classic pragma) has React's own element types. */
  namespace JSX {
    type Element = ReactJSX.Element;
    type ElementType = ReactJSX.ElementType;
    type ElementClass = ReactJSX.ElementClass;
    type ElementAttributesProperty = ReactJSX.ElementAttributesProperty;
    type ElementChildrenAttribute = ReactJSX.ElementChildrenAttribute;
    type IntrinsicAttributes = ReactJSX.IntrinsicAttributes;
    type IntrinsicElements = ReactJSX.IntrinsicElements;
  }
  const wp: {
    element: { createElement: typeof createElement; Fragment: typeof ReactFragment; useEffect: typeof useEffect; useRef: typeof useRef; useState: typeof useState };
    blocks: { registerBlockType: (name: string, settings: Record<string, unknown>) => void; createBlock: (name: string, attributes?: Record<string, unknown>) => Block };
    blockEditor: { useBlockProps: (props?: Record<string, unknown>) => Record<string, unknown>; InspectorControls: C; BlockControls: C };
    components: {
      Placeholder: C<{ icon?: ReactElement; label?: string; instructions?: string }>;
      PanelBody: C<{ title: string }>;
      Button: C<{ variant?: "primary" | "secondary" | "tertiary" | "link"; onClick?: () => void; __next40pxDefaultSize?: boolean }>;
      SelectControl: C<{ label: string; value: string; options: { label: string; value: string; disabled?: boolean }[]; onChange: (v: string) => void; __next40pxDefaultSize?: boolean; __nextHasNoMarginBottom?: boolean }>;
      ToolbarGroup: C;
      ToolbarButton: C<{ onClick: () => void; label?: string }>;
    };
    serverSideRender: C<{ block: string; attributes: Record<string, unknown>; urlQueryArgs?: Record<string, unknown> }>;
    data: {
      select: (store: string) => any;   // eslint-disable-line @typescript-eslint/no-explicit-any
      dispatch: (store: string) => any;   // eslint-disable-line @typescript-eslint/no-explicit-any
      subscribe: (listener: () => void) => () => void;
    };
    i18n: { __: (text: string, domain?: string) => string };
    /**
     * WordPress's REST client. With `parse: false` it resolves with the Response, and throws it when
     * it isn't a 2xx. `nonceEndpoint` and `nonceMiddleware` are how it renews an expired nonce.
     */
    apiFetch: (<T>(options: { path: string; method?: string; data?: unknown; body?: string; headers?: Record<string, string>; signal?: AbortSignal; parse?: boolean }) => Promise<T>) & {
      nonceEndpoint?: string;
      nonceMiddleware?: { nonce: string };
    };
  };
}

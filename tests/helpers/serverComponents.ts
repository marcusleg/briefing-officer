import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

type AsyncComponent = (props: unknown) => Promise<ReactNode>;

const isAsyncComponent = (type: unknown): type is AsyncComponent =>
  typeof type === "function" && type.constructor.name === "AsyncFunction";

/**
 * What a server component renders, ready for Testing Library: every async
 * component among an element's children is replaced by what it renders, since
 * React renders those on the server only.
 */
export const serverRendered = async (node: ReactNode): Promise<ReactNode> => {
  if (Array.isArray(node)) {
    return Promise.all(node.map(serverRendered));
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) {
    return node;
  }
  if (isAsyncComponent(node.type)) {
    return serverRendered(await node.type(node.props));
  }

  const { children } = node.props;
  if (children === undefined) {
    return node;
  }
  const rendered = await serverRendered(children);
  // Spread, so React takes them for the element's own children as written
  // and asks for no keys.
  return Array.isArray(rendered)
    ? cloneElement(node as ReactElement, undefined, ...rendered)
    : cloneElement(node as ReactElement, undefined, rendered);
};

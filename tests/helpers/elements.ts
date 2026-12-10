import { isValidElement, type ReactElement, type ReactNode } from "react";

/** Every element in a rendered tree, without rendering client components. */
export const elements = (node: ReactNode): ReactElement[] => {
  if (Array.isArray(node)) {
    return node.flatMap(elements);
  }
  if (!isValidElement<{ children?: ReactNode; header?: ReactNode }>(node)) {
    return [];
  }
  return [
    node,
    ...elements(node.props.children),
    ...elements(node.props.header),
  ];
};

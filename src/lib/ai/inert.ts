/**
 * Makes feed-controlled text unable to open or close a tag, so an article
 * cannot end its block in a prompt early and continue as instructions. A `<`
 * that starts no tag, as in "a < b", stays.
 */
export const inert = (text: string) => text.replace(/<(?=\/?[a-z!?])/gi, "‹");

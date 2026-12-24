// The team's public address. Writing it here turns on «Асуудал мэдээлэх» and puts it into the privacy policy.
// Everyone who has the app sees it, so use the team's own address and not a person's.
export const contactEmail = '';

/** Until there is an address, the policy points to the store page. */
export function showContact(root) {
  if (contactEmail) root.querySelectorAll('[data-contact]').forEach(place => {
    const link = document.createElement('a');
    link.href = 'mailto:' + contactEmail;
    link.textContent = contactEmail;
    place.replaceChildren(link);
  });
}

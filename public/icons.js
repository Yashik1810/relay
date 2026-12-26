export function icon(name, className = '') {
  return `<span class="ui-icon icon-${name}${className ? ` ${className}` : ''}" aria-hidden="true"></span>`;
}

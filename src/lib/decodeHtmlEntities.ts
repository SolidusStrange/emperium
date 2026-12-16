export function decodeHtmlEntities(text: string): string {
  const decoder = document.createElement('textarea')
  // Solo pasan entidades al decodificador. React muestra el resultado como texto.
  return text.replace(/&(?:amp;)?(#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi, (_, entity: string) => {
    decoder.innerHTML = '&' + entity + ';'
    return decoder.value
  })
}

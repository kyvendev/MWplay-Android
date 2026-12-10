## MW Play Mobile 1.6.2

### Correções
- **Fonte com erro não trava mais a reprodução:** quando o servidor de uma fonte recusa o arquivo (como o erro "HTTP 500" que a TorBox está devolvendo em alguns títulos), o app tenta de novo uma vez e, se continuar falhando, passa sozinho para a próxima fonte, em vez de parar na tela "Não foi possível reproduzir esta fonte".
- **Troca mais rápida:** nesse tipo de erro o app vai direto para a próxima fonte, sem perder tempo tentando outros players com o mesmo link.
- Uma fonte escolhida manualmente que falhou não é tentada de novo na mesma rodada.

# GranaFlow 5.4.0

Aplicativo instalável de finanças pessoais. HTML, CSS e JavaScript, com dados locais em IndexedDB e sincronização pelo Supabase.

## Mapa do projeto

| Caminho | Conteúdo |
| --- | --- |
| index.html, manifest.json, sw.js e ícones | Interface, instalação e cache offline |
| css/ | Estilos, temas e componentes |
| js/ | Lançamentos, recebimentos, cartões, relatórios, conta e sincronização |
| vendor/ | Fontes, bibliotecas e licenças distribuídas com o aplicativo |
| migrations/ | Histórico SQL para revisão e aplicação controlada |
| tests/ | Testes locais e cenários com dados simulados |
| docs/ | [Produto](docs/PRODUCT.md) e [design](docs/DESIGN.md) |
| .github/workflows/ | Verificação de disponibilidade |

## Testes locais

Use Node.js para executar `node tests/receipts.cjs`. Os testes em Python exigem Playwright e Chrome. Execute `python tests/regression.py` e `python tests/offline.py` na raiz. Esses testes simulam a API ou usam um servidor local. O cliente em js/auth.js aponta para produção. Use uma cópia configurada para homologação nos testes com login.

## Publicação

Para preparar uma pasta limpa, execute `python tests/package_web.py ../publicacao` com um destino novo. Envie ao Netlify somente a pasta gerada. Atualize o identificador do cache em sw.js ao mudar os arquivos do aplicativo. Verifique a versão instalada do banco e valide o backup antes da migração. A migração 002 pressupõe que a 001 já esteja instalada.

Mantenha exportações pessoais, credenciais administrativas e backups fora do repositório. O GitHub deve receber os fontes, os testes e a documentação.

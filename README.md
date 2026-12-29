# Minhas Rotas

App web pessoal: importa uma planilha de entregas, organiza a ordem e abre cada parada no Google Maps.

Planilha: a primeira linha deve ter `Endereço` (obrigatório) e, se quiser, `Número`, `Bairro`, `Cidade`, `Estado`, `CEP`, `Cliente`, `Observação`. Veja `exemplo.csv`.

Os endereços ficam salvos só no aparelho; para localizá-los, são enviados ao OpenStreetMap (Nominatim) e ao OSRM.

# Audit de l’ancien Worker VosFactures — état initial

## Source contrôlée

Le Worker lugdurum-facturation-worker a été retrouvé dans le compte Cloudflare personnel deliriousfan7@gmail.com et récupéré par l’API Cloudflare le 12 décembre 2026. Le snapshot exact est versionné dans worker/vosfactures/legacy-worker.snapshot.mjs. Le Worker historique reste en place pour que la V2 continue de fonctionner. Aucun secret ni aucune valeur de secret n’ont été copiés dans le dépôt.

Les métadonnées Cloudflare indiquent un Worker à handler fetch, modifié le 22 mai 2026, sans binding D1 ni déclencheur scheduled. Les bindings observés sont deux secrets serveur (LUGDURUM_FACTURATION_KEY et VOSFACTURES_API_TOKEN) et des paramètres de fournisseur, d’origine et d’identité vendeur. Les valeurs des secrets n’ont pas été lues. L’observabilité a les journaux persistants et redact_query_string désactivé.

## Routes et comportements observés

| Route | Comportement du snapshot | Remarque |
|---|---|---|
| OPTIONS, routes connues | CORS et préflight | L’origine par défaut vise la V2 GitHub Pages et l’autorisation accepte aussi localhost. Les origines V3 devront être configurées explicitement. |
| GET /health | Santé du Worker, sans appel VosFactures | Ce n’est pas un test de connexion au fournisseur. |
| GET /invoices | Liste les factures du compte via l’API VosFactures; filtre facultatif par oid | Le client V2 utilise aussi cette lecture comme test de connexion; elle peut donc lire la liste des factures. |
| POST /invoices | Valide et normalise la facture, ajoute la mention de franchise, cherche d’abord un même oid, puis crée chez VosFactures | Recherche par oid utile pour les reprises, mais non atomique en cas d’appels concurrents ou de réponse perdue après création. Aucun reçu D1. |
| GET /invoices/{id} | Récupère une facture et en renvoie une projection | À relier à la commande et au document local dans D1. |
| GET /invoices/{id}/pdf | Télécharge et renvoie le PDF sans cache | Le stockage et la référence documentaire D1 sont à définir. |
| POST /invoices/{id}/send | Demande l’envoi e-mail à VosFactures | Une reprise doit éviter les envois multiples et conserver le statut résultant. |

Le client V2 en docs/lugdurum-facturation-client.js utilise l’en-tête X-Lugdurum-Key conservé uniquement en mémoire de session, n’enregistre pas le token API VosFactures et ne met pas les factures en file hors ligne. Il transmet commande_id comme oid. Le client expose testConnection, mais celle-ci fait une requête GET /invoices; le Worker ne traite pas de route dédiée de test VosFactures.

## Fonctions et écarts

Le snapshot comprend le routeur et des fonctions de nettoyage, validation des lignes, normalisation de facture, construction d’URL et réponses, authentification, lecture/écriture HTTP VosFactures, recherche par oid et handlers de liste/création/détail/PDF/envoi. Les équivalents V3 ne sont pas encore validés.

Écarts à traiter avant intégration définitive :

- Aucun binding D1 ni sauvegarde durable des références prestataire, statuts et documents.
- Pas de clé d’idempotence persistée ni d’unicité transactionnelle autour de la création; oid est seulement recherché avant POST.
- Les reprises après délai réseau sont ambiguës : il faut réconcilier la facture côté prestataire avant toute nouvelle émission.
- La mention de franchise est ajoutée au texte, mais la validation actuelle laisse passer un taux de taxe fourni sur une ligne; la V3 doit imposer et tester les règles validées de franchise en base.
- Le GET VosFactures place api_token dans l’URL. Les réglages Cloudflare historiques n’activent pas le masquage des paramètres; vérifier les chemins de logs et activer une configuration qui protège les secrets avant tout déploiement V3.
- Le handler d’erreur peut retourner provider_payload. La V3 doit réduire les erreurs, expurger les secrets et ne pas persister de réponses provider contenant des données personnelles sans besoin.
- Les valeurs vendeur par défaut sont dans le code source. Le Worker V3 doit lire une configuration serveur vérifiée, sans exposer de secrets ni altérer les historiques.
- Le snapshot source n’a pas encore de tests de contrat synthétiques et aucun appel réel à VosFactures n’a été réalisé dans cet audit.

## Contrat V3 exigé

Conserver le compte VosFactures actuel, l’historique, les références et la numérotation fournie par le prestataire. Ajouter une clé d’idempotence durable et une machine d’état D1 pour les opérations de facturation, avec réservation unique avant appel externe et réconciliation sûre après timeout. Écrire la facture et le journal métier en D1 après confirmation provider, sans modifier directement une facture déjà émise. Ne jamais retenter automatiquement une création ambiguë avant lecture/réconciliation.

Les secrets restent dans les bindings serveur du compte Cloudflare Lugdurum. L’accès V3 doit être protégé par le rôle admin Worker; l’ancienne clé partagée ne doit pas être embarquée dans le frontend. Le test de connexion doit tester le fournisseur sans créer de facture et retourner un état limité. Aucun secret de compte ne doit être déplacé de l’ancien Worker tant que la procédure de rotation et de mise en service n’est pas validée. Le Worker historique reste opérationnel tant que la V2 est utilisée.

## Qualification synthétique attendue

Écrire les tests avec un fournisseur simulé et des réponses déterministes : configuration manquante, auth refusée, connectivité réussie/échouée, création validée en franchise, même idempotency key rejouée, deux requêtes concurrentes, timeout après acceptation fournisseur suivi d’une réconciliation, erreur provider, lecture liste/détail, PDF, envoi e-mail et reprise après fermeture réseau. Vérifier qu’aucun cas ne génère une vraie facture et que le ticket ou l’état métier ne se duplique pas.

État : source récupérée et snapshot versionné; audit fonctionnel initial fait; intégration Worker D1 et tests de qualification restent à réaliser. Aucune ressource du compte personnel n’a été modifiée.

## Intégration candidate dans LugdurumAPI

Le module worker/vosfactures/integration.mjs reprend les routes de consultation, PDF, émission et envoi du contrat historique. Le rôle administrateur est contrôlé côté Worker. La création exige un document brouillon sans numéro historique, un montant concordant et une TVA nulle avec la mention de franchise. La référence de commande sert d’oid, comme dans la V2. Une réservation unique dans sync_operations protège les reprises et la concurrence. Une réponse ambiguë bloque toute nouvelle émission jusqu’à réconciliation explicite par lecture du prestataire. Les références confirmées sont enregistrées dans documents avec contrôle de révision.

Les écritures sont désactivées par défaut et nécessitent une configuration serveur dédiée en développement. Aucun secret n’a été copié. Les tests utilisent exclusivement un faux fournisseur et SQLite en mémoire. La configuration du compte dédié, la qualification du contrat réel en lecture, l’interface de gestion des brouillons et la résolution manuelle des envois ambigus restent à terminer. Le Worker historique n’a pas été modifié.

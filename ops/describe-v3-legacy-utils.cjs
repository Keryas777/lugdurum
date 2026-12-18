const fs=require('node:fs'),a=require('acorn');
const port=fs.readFileSync('worker/legacy-utils.mjs','utf8');
const names=new Set(a.parse(port,{ecmaVersion:'latest',sourceType:'module'}).body.filter(n=>n.type==='FunctionDeclaration').map(n=>n.id.name));
const descriptions={
 utilsString:'Convertit en texte sans espaces périphériques, avec traitement des dates et valeurs absentes.',
 utilsNumber:'Convertit les nombres et décimales françaises, avec valeur de secours.',
 utilsBoolean:'Interprète les booléens, nombres et libellés français ou anglais.',
 utilsArray:'Conserve les tableaux et renvoie un tableau vide autrement.',
 utilsObject:'Conserve les objets non tableaux et renvoie un objet vide autrement.',
 hasOwn:'Vérifie la présence d’une propriété propre.',
 isBlank:'Détecte une valeur absente ou un texte vide après nettoyage.',
 coalesce:'Retourne la première valeur non nulle et non vide.',
 parseJson:'Décode le JSON, conserve les objets et utilise une valeur de secours en cas d’erreur.',
 parseJsonArray:'Décode un tableau JSON ou retourne un tableau vide.',
 parseJsonObject:'Décode un objet JSON non tableau ou retourne un objet vide.',
 stringifyJsonCell:'Convertit une valeur en cellule JSON en conservant les chaînes existantes.',
 normalizeText:'Normalise la casse et retire les accents après conversion en texte.',
 normalizeKey:'Normalise une clé et remplace les séparateurs par des traits de soulignement.',
 slugify:'Produit un identifiant en majuscules limité en longueur avec valeur de secours.',
 indexBy:'Indexe les éléments par propriété et ignore les clés vides.',
 groupBy:'Regroupe les éléments selon une propriété ou une fonction, avec groupe de secours.',
 uniqueBy:'Déduplique selon une clé, avec index de secours pour les clés absentes.',
 mergeByKey:'Fusionne deux collections par clé avec priorité à la première.',
 chunkArray:'Découpe une collection en blocs de taille minimale un.',
 sumBy:'Additionne les valeurs numériques obtenues par propriété ou fonction.',
 cleanObject:'Retire les propriétés dont la valeur est indéfinie.',
 removeEmptyKeys:'Retire les propriétés indéfinies, nulles ou vides.',
 pickKeys:'Sélectionne les propriétés propres demandées.',
 omitKeys:'Copie les propriétés hors de la liste d’exclusion.',
 shallowClone:'Copie les propriétés propres dans un nouvel objet.'
};
const callbacks={
 indexBy:['Ajoute l’élément à l’index lorsque sa clé est renseignée.'],
 groupBy:['Résout la clé et ajoute l’élément au groupe correspondant.'],
 uniqueBy:['Calcule la clé ou l’index de secours et conserve le dernier élément.','Retourne chaque élément dédupliqué depuis la table de clés.'],
 mergeByKey:['Indexe les éléments secondaires par clé.','Remplace les valeurs par les éléments prioritaires.','Transforme les clés de l’index en collection.'],
 sumBy:['Lit la valeur par fonction ou propriété puis ajoute sa conversion numérique.'],
 cleanObject:['Copie une propriété si elle est définie.'],
 removeEmptyKeys:['Copie une propriété non vide.'],
 pickKeys:['Copie la propriété demandée si elle existe directement.'],
 omitKeys:['Marque une clé à exclure.','Copie les propriétés non exclues.'],
 shallowClone:['Copie une propriété de l’objet source.']
};
const source=fs.readFileSync('apps-script/09_utils.js','utf8');
const ast=a.parse(source,{ecmaVersion:'latest',locations:true}); const result=[];
for(const root of ast.body){
 if(root.type!=='FunctionDeclaration'||!names.has(root.id.name))continue;
 const name=root.id.name; let index=0;
 function visit(n){
  if(!n||!n.type)return;
  if(n===root||n.type==='FunctionExpression'||n.type==='ArrowFunctionExpression'){
   let description=n===root?(descriptions[name]||'Délègue à '+source.slice(n.body.start,n.body.end).match(/return (\w+)\(/)?.[1]+'.'):callbacks[name]?.[index++];
   if(!description)throw Error('description '+name);
   const deps=new Set();
   function calls(x){if(!x||!x.type)return;if(x.type==='CallExpression'&&x.callee.type==='Identifier'&&names.has(x.callee.name))deps.add(x.callee.name);for(const y of Object.values(x))if(Array.isArray(y))y.forEach(calls);else if(y?.type)calls(y);}
   calls(n);
   result.push({line:n.loc.start.line,column:n.loc.start.column+1,description,dependencies:[...deps].join(', ')||'Aucune dépendance utilitaire directe',
    destination:'worker/legacy-utils.mjs: '+name});
  }
  for(const y of Object.values(n))if(Array.isArray(y))y.forEach(visit);else if(y?.type)visit(y);
 }
 visit(root);
}
console.log(JSON.stringify(result));

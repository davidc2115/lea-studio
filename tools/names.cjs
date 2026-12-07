/* Listes de prénoms / noms par origine et règles de compatibilité (partagées par audit.cjs et coherence.cjs). */
// ---------- Noms par origine ----------
const POOLS = {
  europe: {
    first: "Camille Manon Chloé Julie Pauline Laura Marine Élodie Audrey Charlotte Mathilde Claire Émilie Sophie Céline Aurélie Justine Margot Elsa Anaïs Agathe Romane Louise Alice Clara Eva Juliette Lucie Noémie Océane Estelle Hélène Nathalie Isabelle Valérie Sandrine Virginie Delphine Karine Gaëlle Solène Maëlle Coralie Lisa Morgane Victoire Bérénice Capucine Apolline Héloïse Ludivine Anouk Jeanne Constance".split(" "),
    last: "Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Simon Laurent Lefebvre Michel David Bertrand Roux Vincent Fournier Morel Girard André Mercier Dupont Lambert Bonnet François Legrand Garnier Faure Rousseau Blanc Guérin Muller Henry Roussel Nicolas Perrin Morin Mathieu Clément Gauthier Dumont Fontaine Chevalier Robin Masson Picard Lemaire Duval Joly Meyer Lucas Brun Aubert Renaud Collet Vidal Rolland Leclerc Marchand Barbier Arnaud Giraud Charpentier".split(" "),
  },
  medit: {
    first: "Giulia Chiara Francesca Alessandra Elena Sofia Marta Lucia Maria Ilaria Alba Nerea Carla Bianca Valentina Serena Federica Paola Rosa Carmen".split(" "),
    last: "Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Fernández Ruiz Navarro Costa Santos Pereira Conti Gallo Moretti Lombardi".split(" "),
  },
  slave: {
    first: "Anastasia Natasha Svetlana Olga Irina Katya Ekaterina Tatiana Oksana Milena Yana Darya Alina Polina Ksenia Zofia Agnieszka Vera Lena Mila".split(" "),
    last: "Ivanova Petrova Smirnova Kuznetsova Popova Sokolova Volkova Novikova Kowalska Nowak Wiśniewska Horvat Novak Kovač Morozova Pavlova Lebedeva Kozlova Zielińska Dvořáková".split(" "),
  },
  afro: {
    first: "Aminata Fatou Awa Mariama Kadiatou Oumou Binta Adjoa Ama Nneka Chioma Amara Imani Ayo Kemi Fanta Coumba Rokia Assa Djeneba Yewande Folake Abena Akosua Naomie Grace Prisca Ornella Aïssatou Adja Fatoumata Mariam Oumy Ndeye Khady Astou Mame Sokhna Dieynaba Bintou Salimata Hawa Kadi Nana Efua Adwoa Zainab Folasade Ngozi Ifeoma Wambui Achieng Makena Thandiwe Nomvula".split(" "),
    last: "Traoré Diallo Diop Ndiaye Koné Camara Sow Coulibaly Keïta Touré Sylla Fofana Mensah Okafor Adeyemi Kouassi Bamba Cissé Doumbia Sanogo Mbaye Faye Kamara Mendy Gomis Owusu Boateng Nwosu Diarra Konaté Sy Ndao Gueye Seck Fall Thiam Sarr Ndour Wade Kane Dia Niang Mbengue Diaw Okonkwo Eze Obi Ilunga Kabongo Lukaku Tshimanga Nkosi Dlamini Mutua Kamau Odhiambo Asante Appiah Agyeman".split(" "),
  },
  asie_est: {
    first: "Mei Lin Yuki Sakura Hana Aiko Mai Xiao Jia Yuna Min-ji Seo-yeon Eun-ji Linh Lan Ngoc Akemi Keiko Rin Haruka Mika Nanami Thuy Hoa Xin Yan Qing Lian Ayaka Ling Wei Sora Yumi Emi Hyejin Jisoo Nari Huong Trang Phuong Mio Kaori Natsuki Hua Lili Yuna-li Xiu Ying Fang Jing Hui Qian Thao Mie Nhung".split(" "),
    last: "Nguyen Tran Pham Wang Li Zhang Liu Chen Yang Huang Kim Park Lee Choi Tanaka Suzuki Sato Takahashi Watanabe Yamamoto Nakamura Kobayashi Vu Hoang Do Lam Zhou Xu Song Han Bui Dang Ngo Duong Ly Ho Truong Phan Lim Tan Ong Koh Yamada Inoue Kato Ito Hayashi Mori Ishikawa Jung Kang Cho Yoon Shin".split(" "),
  },
  asie_sud: {
    first: "Priya Ananya Deepa Anjali Kavya Riya Meera Neha Pooja Shreya Divya Ishani Tara Nisha Sana Aisha".split(" "),
    last: "Sharma Patel Singh Kapoor Iyer Banerjee Gupta Reddy Nair Mehta Chopra Rao Das Bose Malhotra".split(" "),
  },
  mena: {
    first: "Yasmine Leïla Nour Samira Amira Salma Soraya Rania Meriem Hind Zineb Dounia Kenza Malika Houda Samia Nadia Inès Myriam Sofia Lina Sarah Farah Imane Wafa Asma Warda Aïcha".split(" "),
    last: "Benali Haddad Khalil Mansour Amrani El Idrissi Benyahia Bouaziz Cherif Saïdi Belkacem Hamdi Nasri Zeroual Khelifi Mebarki Rahmani Tazi Boudjema Hadj".split(" "),
  },
  latine: {
    first: "Valentina Camila Lucía Gabriela Mariana Daniela Carmen Isabela Paola Ximena Luz Catalina Fernanda Juana Rosa Sofía Alejandra Natalia Adriana Marisol".split(" "),
    last: "García Rodríguez Martínez López González Pérez Sánchez Ramírez Torres Flores Rivera Gómez Díaz Reyes Morales Ortiz Castillo Vargas Herrera Mendoza".split(" "),
  },
};
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Origines possibles d'un prénom / d'un nom (selon les listes) ; vide = inconnu (pas de jugement)
const FIRST_ORIGINS = {}, LAST_ORIGINS = {};
for (const [o, p] of Object.entries(POOLS)) {
  for (const n of p.first) (FIRST_ORIGINS[norm(n)] = FIRST_ORIGINS[norm(n)] || new Set()).add(o);
  for (const n of p.last) (LAST_ORIGINS[norm(n)] = LAST_ORIGINS[norm(n)] || new Set()).add(o);
}
// Quelques marqueurs fréquents hors listes
const LAST_PATTERNS = [[/ova$|eva$|ska$|enko$|vich$/, "slave"], [/^(ben|el|ait) /, "mena"]];
const COMPAT = {
  europe: ["europe", "slave", "medit", "latine"], medit: ["medit", "europe", "mena", "latine"], slave: ["slave", "europe"],
  afro: ["afro"], asie_est: ["asie_est"], asie_sud: ["asie_sud"], mena: ["mena", "medit"],
  latine: ["latine", "medit", "europe"], metisse: Object.keys(POOLS),
};
function originKey(eth) {
  const e = String(eth || "").toLowerCase();
  if (/maghr|nord-africaine|moyen-orient/.test(e)) return "mena";
  if (/afro|africaine/.test(e)) return "afro";
  if (/est-asiatique|^asiatique/.test(e)) return "asie_est";
  if (/sud-asiatique/.test(e)) return "asie_sud";
  if (/latin/.test(e)) return "latine";
  if (/métisse/.test(e)) return "metisse";
  if (/méditerran/.test(e)) return "medit";
  if (/slave|de l'est/.test(e)) return "slave";
  return "europe";
}
function originsOfFirst(n) { return FIRST_ORIGINS[norm(n.split("-")[0])] || FIRST_ORIGINS[norm(n)] || null; }
function originsOfLast(n) {
  const s = LAST_ORIGINS[norm(n)];
  if (s) return s;
  for (const [re, o] of LAST_PATTERNS) if (re.test(norm(n))) return new Set([o]);
  return null;
}
const fits = (set, okList) => !set || [...set].some((o) => okList.indexOf(o) >= 0);

module.exports = { POOLS, COMPAT, originKey, originsOfFirst, originsOfLast, fits, norm };

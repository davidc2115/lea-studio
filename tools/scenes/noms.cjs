// Prénoms et noms par origine. Chaque nom complet n'est donné qu'une fois dans tout le catalogue.
const w = (s) => s.trim().split(/\s*,\s*/);
module.exports = {
  "européenne": { p: w("Adèle, Agathe, Albane, Alix, Apolline, Armelle, Aude, Bérénice, Capucine, Céleste, Clotilde, Coline, Diane, Edwige, Élise, Éloïse, Emma, Estelle, Fanny, Flavie, Florine, Garance, Gwenaëlle, Hélène, Hermine, Honorine, Inès, Jeanne, Joséphine, Judith, Julie, Lise, Lucile, Ludivine, Maëlle, Margaux, Marion, Mathilde, Maud, Mélanie, Mireille, Nathalie, Noémie, Océane, Odile, Ophélie, Pauline, Philippine, Quitterie, Raphaëlle, Romane, Roxane, Ségolène, Servane, Solenn, Sophie, Suzanne, Tiphaine, Valentine, Véronique, Violaine, Viviane, Yseult, Zélie, Bénédicte, Corinne, Delphine, Fabienne, Geneviève, Isaure, Karine, Laurence, Muriel, Sandrine, Sylvie"),
    n: w("Aubert, Bailly, Barbier, Baudouin, Beaumont, Besnard, Billard, Bonnet, Bouchard, Boulanger, Bourdon, Briand, Carlier, Chevallier, Collet, Cordier, Couturier, Delacroix, Delaunay, Descamps, Didier, Ducasse, Dufour, Duval, Fabre, Faure, Ferrand, Fleury, Forestier, Gaillard, Garnier, Gilbert, Girard, Grandjean, Guérin, Guillot, Hamon, Hervieu, Huet, Humbert, Jacquet, Jourdan, Kerguelen, Lacroix, Lambertin, Langlois, Lavigne, Leblanc, Leclerc, Ledoux, Lemoine, Levasseur, Maillard, Marchand, Marchal, Martel, Maury, Meunier, Millet, Monnier, Morvan, Navarre, Noiret, Pasquier, Pelletier, Perrault, Pichon, Pinard, Poirier, Prigent, Quentin, Renard, Ribeyre, Rivière, Rolland, Rousseau, Sauvage, Seguin, Tanguy, Texier, Thibault, Vallet, Vasseur, Verdier, Vidal, Weber") },
  "méditerranéenne": { p: w("Alessia, Bianca, Carla, Chiara, Donatella, Elisabetta, Fiorella, Giulia, Ilaria, Loredana, Marcella, Ornella, Paola, Raffaella, Serena, Tiziana, Vittoria, Calliope, Despina, Eleni, Ioanna, Xenia, Beatriz, Catarina, Lurdes"),
    n: w("Amato, Barbieri, Caruso, Conti, De Luca, Esposito, Ferraro, Galli, Lombardi, Mancini, Moretti, Pellegrini, Rinaldi, Romano, Sartori, Valentini, Zanetti, Kostas, Pappas, Almeida, Carvalho, Moreira, Teixeira") },
  "latine": { p: w("Adriana, Camila, Daniela, Esmeralda, Fernanda, Gabriela, Isabela, Jimena, Luciana, Marisol, Natalia, Paloma, Rocío, Soledad, Thaís, Valeria, Ximena, Yolanda, Catalina, Belén"),
    n: w("Aguilar, Benítez, Cabrera, Delgado, Espinoza, Fuentes, Guzmán, Herrera, Ibarra, Jiménez, Lozano, Mendoza, Navarro, Ortega, Paredes, Quiroga, Rojas, Salazar, Valdez, Zamora") },
  "métisse": { p: w("Aïda, Cassandre, Dahlia, Éden, Gaëlle, Indra, Jade, Kenza, Lorna, Maïa, Naomi, Oriane, Priscille, Selma, Tamara, Uma, Yaël, Zoé, Noor, Malia"),
    n: w("Baptiste, Célestin, Dorval, Fontenelle, Hoarau, Ismaël, Joseph, Laurac, Montrose, Payet, Rivel, Saint-Clair, Techer, Valcin, Warren, Zéphir") },
  "africaine": { p: w("Aminata, Binta, Coumba, Djenaba, Fatou, Hawa, Khady, Mariama, Ndeye, Oumou, Ramata, Safiatou, Awa, Nafissa, Yacine"),
    n: w("Ba, Camara, Coulibaly, Diabaté, Diallo, Diop, Fofana, Keïta, Kouyaté, Ndiaye, Sarr, Sissoko, Touré, Traoré, Mbaye") },
  "slave": { p: w("Alina, Bogdana, Daria, Ekaterina, Galina, Irina, Katarina, Ludmila, Milena, Nadja, Oksana, Polina, Radka, Svetlana, Tatiana, Vesna, Yelena, Zora"),
    n: w("Antonova, Belova, Dragan, Fedorova, Horvat, Ivanova, Jankovic, Kowalska, Lazarev, Marinova, Nowak, Orlova, Petrova, Romanova, Sokolova, Volkova, Zielinska") },
  "est-asiatique": { p: w("Akemi, Chiyo, Hana, Jiwon, Keiko, Lihua, Mei, Naoko, Ryoko, Sakura, Thuy, Yuna, Xiu, Emiko, Minh-Anh"),
    n: w("Chen, Fujita, Hayashi, Kimura, Li, Matsuda, Nguyen, Ogawa, Park, Sato, Tran, Watanabe, Yoon, Zhang, Pham") },
  "sud-asiatique": { p: w("Anjali, Devika, Isha, Kavita, Lakshmi, Meera, Priya, Rani, Shanti, Tanvi, Usha, Nisha"),
    n: w("Agarwal, Bhatt, Chandra, Desai, Iyer, Kapoor, Mehta, Nair, Patel, Rao, Sharma, Verma") },
  "maghrébine": { p: w("Amel, Dounia, Farah, Hanane, Imane, Jihane, Leïla, Malika, Nadia, Ouarda, Rania, Samira, Wafa, Yasmina, Zineb"),
    n: w("Amrani, Benali, Cherif, Djebbar, Fassi, Ghazali, Hamidi, Idrissi, Kaci, Lahlou, Mansouri, Naciri, Rahmani, Saïdi, Tazi, Ziani") },
  "nordique": { p: w("Astrid, Birgit, Dagny, Elin, Freja, Greta, Hedda, Ingrid, Karin, Linnea, Maren, Ragnhild, Signe, Tove, Ylva"),
    n: w("Andersen, Berg, Dahl, Eriksson, Fjeld, Hansen, Holm, Johansson, Kristiansen, Lund, Nilsson, Olsen, Solberg, Thorsen, Vik") },
};
